import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';

// Dedicated local review origin. Only serves a chosen compiled output directory;
// it cannot expose the repository, source, .git, or certificate private keys.
const variant = process.argv[2];
const allowed = ['baseline-disabled', 'disabled', 'missing', 'enabled', 'e2e-only', 'audit-enabled', 'audit-disabled'];
if (!allowed.includes(variant)) throw new Error('Unknown review build.');
const root = path.resolve(`coverage/i7e31/${variant}`);
const port = Number(process.argv[3] ?? 5196);
const tls = process.argv[4] === '--https';
const host = tls ? '0.0.0.0' : '127.0.0.1';
if (tls && !['enabled', 'disabled', 'baseline-disabled'].includes(variant)) throw new Error('Phone HTTPS serves only clean acceptance/rollback builds, never audit entries.');
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.cer': 'application/x-x509-ca-cert' };
const manifest = variant.startsWith('audit-') ? JSON.parse(fs.readFileSync(`${root}/.vite/manifest.json`)) : null;
const request = (req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'https://review.local').pathname); } catch { res.writeHead(400).end(); return; }
  if (manifest && url === '/@react-refresh') {
    // Older fixtures install DEV refresh plumbing before importing a page.
    // Compiled production modules have no refresh runtime; this test-only shim
    // lets those fixtures exercise the identical compiled parser and UI.
    res.writeHead(200, { 'Content-Type': 'application/javascript' }).end('export default { injectIntoGlobalHook() {} };'); return;
  }
  if (manifest && /^\/(src|tests|coverage)\//.test(url)) {
    const file = manifest[url.slice(1)]?.file;
    if (!file) { res.writeHead(404).end(); return; }
    // A re-export facade, rather than an HTTP redirect, guarantees that tests
    // and the app evaluate one canonical asset URL (including transient state).
    res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' })
      .end(`export * from "/${file}"; import * as entry from "/${file}"; export default entry.default;`); return;
  }
  let file = path.resolve(root, `.${url}`);
  if (!file.startsWith(`${root}${path.sep}`) && file !== root) { res.writeHead(403).end(); return; }
  if (url.includes('/.') || /\.(?:ts|tsx|pem|key)$/i.test(url)) { res.writeHead(404).end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(url)) { res.writeHead(404).end(); return; }
    file = path.join(root, 'index.html');
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
};
const server = tls ? https.createServer({ key: fs.readFileSync('coverage/i7e31/tls/server-key.pem'), cert: fs.readFileSync('coverage/i7e31/tls/server.pem') }, request) : http.createServer(request);
server.listen(port, host, () => process.stdout.write(`${tls ? 'https' : 'http'}://${host}:${port} ${variant} (local only, no deployment)\n`));
if (tls) {
  // Bootstrap serves exactly the PUBLIC root certificate, never private keys,
  // fixtures, app data, or source. Verify its fingerprint before device trust.
  http.createServer((req, res) => {
    if (req.url !== '/activation-review-ca.cer') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Cache-Control': 'no-store' });
    fs.createReadStream('coverage/i7e31/tls/activation-review-ca.cer').pipe(res);
  }).listen(5197, '0.0.0.0');
}
