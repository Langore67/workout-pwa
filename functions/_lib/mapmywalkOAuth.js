const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const DEFAULT_AUTHORIZATION_URL = 'https://www.mapmyfitness.com/v7.2/oauth2/authorize/';
export const DEFAULT_TOKEN_URL = 'https://api.mapmyfitness.com/v7.2/oauth2/access_token/';
const SESSION_COOKIE = 'ironforge_mapmywalk_session';
const STATE_TTL = 600;
const SESSION_TTL = 60 * 60 * 24 * 30;

const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unb64 = value => Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/') + '='.repeat((4-value.length%4)%4)), c => c.charCodeAt(0));
const random = n => { const bytes = new Uint8Array(n); crypto.getRandomValues(bytes); return b64(bytes); };
const hash = async value => b64(await crypto.subtle.digest('SHA-256', textEncoder.encode(value)));
const json = (body, status=200, headers={}) => new Response(JSON.stringify(body), { status, headers: { 'content-type':'application/json', 'cache-control':'no-store', ...headers } });
const cookie = (name, value, maxAge, path='/') => `${name}=${value}; Max-Age=${maxAge}; Path=${path}; HttpOnly; Secure; SameSite=Lax`;
const cookies = request => Object.fromEntries((request.headers.get('Cookie') || '').split(';').map(v => v.trim().split('=' ,2)).filter(v => v[0]));
const origin = env => env.MAPMYWALK_CALLBACK_URL || 'https://workout-pwa-968.pages.dev/mapmyfitness/callback';

async function keyFor(env) {
  if (!env.MAPMYWALK_TOKEN_ENCRYPTION_KEY) throw new Error('MAPMYWALK_TOKEN_ENCRYPTION_KEY is required');
  const raw = textEncoder.encode(env.MAPMYWALK_TOKEN_ENCRYPTION_KEY);
  const digest = await crypto.subtle.digest('SHA-256', raw);
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt','decrypt']);
}
async function seal(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM', iv}, await keyFor(env), textEncoder.encode(JSON.stringify(value)));
  return JSON.stringify({ iv:b64(iv), ciphertext:b64(encrypted) });
}
async function open(env, value) {
  const parsed = JSON.parse(value); const plain = await crypto.subtle.decrypt({name:'AES-GCM', iv:unb64(parsed.iv)}, await keyFor(env), unb64(parsed.ciphertext));
  return JSON.parse(textDecoder.decode(plain));
}
const kv = (env, name) => env[name];

export async function start(request, env) {
  if (request.method !== 'GET' || !env.MAPMYWALK_CLIENT_ID || !kv(env,'MAPMYWALK_OAUTH_STATE')) return json({error:'unavailable'}, 503);
  const session = random(32), state = random(32), sessionHash = await hash(session), stateHash = await hash(state);
  await kv(env,'MAPMYWALK_OAUTH_STATE').put(`state:${stateHash}`, JSON.stringify({sessionHash, issuedAt:Date.now()}), {expirationTtl:STATE_TTL});
  await kv(env,'MAPMYWALK_OAUTH_STATE').put(`session:${sessionHash}`, JSON.stringify({createdAt:Date.now()}), {expirationTtl:SESSION_TTL});
  const url = new URL(env.MAPMYWALK_AUTHORIZATION_URL || DEFAULT_AUTHORIZATION_URL);
  url.search = new URLSearchParams({client_id:env.MAPMYWALK_CLIENT_ID, response_type:'code', redirect_uri:origin(env), state}).toString();
  return new Response(null, {status:302, headers:{location:url.toString(), 'cache-control':'no-store', 'set-cookie':cookie(SESSION_COOKIE,session,SESSION_TTL)}});
}

async function tokenExchange(env, params, fetchImpl) {
  const response = await fetchImpl(env.MAPMYWALK_TOKEN_URL || DEFAULT_TOKEN_URL, {method:'POST', headers:{'content-type':'application/x-www-form-urlencoded', accept:'application/json'}, body:new URLSearchParams({...params, client_id:env.MAPMYWALK_CLIENT_ID, client_secret:env.MAPMYWALK_CLIENT_SECRET, redirect_uri:origin(env)})});
  if (!response.ok) throw new Error('token_exchange_failed');
  const data = await response.json(); if (!data.access_token) throw new Error('invalid_token_response'); return data;
}

export async function callback(request, env, fetchImpl=fetch) {
  if (request.method !== 'GET') return json({error:'method_not_allowed'},405);
  const query = new URL(request.url).searchParams, state = query.get('state'), code = query.get('code'), browser = cookies(request)[SESSION_COOKIE];
  if (!state || !code || !browser) return json({error:'invalid_oauth_state'},400);
  const record = await kv(env,'MAPMYWALK_OAUTH_STATE')?.get(`state:${await hash(state)}`,'json');
  if (!record || record.sessionHash !== await hash(browser)) return json({error:'invalid_oauth_state'},400);
  await kv(env,'MAPMYWALK_OAUTH_STATE').delete(`state:${await hash(state)}`);
  try {
    const data = await tokenExchange(env, {grant_type:'authorization_code', code}, fetchImpl);
    const token = {accessToken:data.access_token, refreshToken:data.refresh_token || null, tokenType:data.token_type || 'Bearer', scope:data.scope || null, expiresAt:Date.now() + Number(data.expires_in || 3600)*1000};
    await kv(env,'MAPMYWALK_TOKENS').put(`session:${record.sessionHash}`, await seal(env, token), {expirationTtl:SESSION_TTL});
    return new Response('MapMyWalk connected. You may close this window.', {headers:{'content-type':'text/plain','cache-control':'no-store'}});
  } catch { return json({error:'oauth_exchange_failed'},502); }
}

async function accessToken(request, env, fetchImpl) {
  const session = cookies(request)[SESSION_COOKIE]; if (!session) return null;
  const sessionHash = await hash(session), store = kv(env,'MAPMYWALK_TOKENS'), raw = await store?.get(`session:${sessionHash}`); if (!raw) return null;
  let token; try { token = await open(env, raw); } catch { return null; }
  if (token.expiresAt > Date.now()+60000) return {token, sessionHash};
  if (!token.refreshToken) return null;
  try { const next = await tokenExchange(env,{grant_type:'refresh_token', refresh_token:token.refreshToken},fetchImpl); token={...token, accessToken:next.access_token, refreshToken:next.refresh_token || token.refreshToken, expiresAt:Date.now()+Number(next.expires_in||3600)*1000}; await store.put(`session:${sessionHash}`,await seal(env,token),{expirationTtl:SESSION_TTL}); return {token,sessionHash}; } catch { return null; }
}
export async function status(request, env, fetchImpl=fetch) { const auth=await accessToken(request,env,fetchImpl); return auth ? json({connected:true, expiresAt:new Date(auth.token.expiresAt).toISOString(), scope:auth.token.scope}) : json({error:'unauthorized'},401); }
export async function activities(request, env, fetchImpl=fetch) {
  const auth=await accessToken(request,env,fetchImpl); if (!auth) return json({error:'unauthorized'},401);
  if (!env.MAPMYWALK_ACTIVITIES_URL) return json({error:'activities_endpoint_not_configured'},503);
  const url=new URL(env.MAPMYWALK_ACTIVITIES_URL); const input=new URL(request.url); for(const key of ['limit','offset','page']) if(input.searchParams.has(key)) url.searchParams.set(key,input.searchParams.get(key));
  const response=await fetchImpl(url,{headers:{accept:'application/json', 'Api-Key':env.MAPMYWALK_CLIENT_ID, authorization:`Bearer ${auth.token.accessToken}`}}); if(!response.ok) return json({error:'provider_request_failed'},502); return new Response(await response.text(),{headers:{'content-type':'application/json','cache-control':'no-store'}});
}
