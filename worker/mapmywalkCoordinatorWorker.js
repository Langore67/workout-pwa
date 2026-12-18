import { MapMyWalkCoordinator } from '../functions/_lib/MapMyWalkCoordinator.js';

export { MapMyWalkCoordinator };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return new Response('ok', { headers: { 'cache-control': 'no-store' } });
    return new Response('not found', { status: 404 });
  }
};
