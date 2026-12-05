import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';

const script = name => path.resolve('scripts', name);
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ironforge-portability-test-'));
const run = (file, cwd, env = {}) => spawnSync(process.execPath, [file], {
  cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 30000,
});

test('frozen runner requires explicit inputs and preserves original assertions and captures', () => {
  const cwd = scratch(), reference = path.join(cwd, 'accepted'), output = path.join(cwd, 'output');
  fs.mkdirSync(reference);
  fs.mkdirSync(path.join(cwd, 'tests'));
  const original = fs.readFileSync('tests/structured-personal-records-production.spec.ts');
  fs.writeFileSync(path.join(cwd, 'tests/structured-personal-records-production.spec.ts'), original);
  for (const engine of ['chromium', 'iphone']) fs.writeFileSync(path.join(reference, `after-${engine}.json`), '{"synthetic":true}');
  const backup = path.join(cwd, 'synthetic-backup.json');
  fs.writeFileSync(backup, '{"synthetic":true}');
  const file = script('prepare-i7e31-frozen.mjs');
  assert.notEqual(run(file, cwd, { IRONFORGE_E31_FROZEN_REFERENCE: '', IRONFORGE_E31_FROZEN_BACKUP: '' }).status, 0);
  const env = { IRONFORGE_E31_FROZEN_REFERENCE: reference, IRONFORGE_E31_FROZEN_BACKUP: backup, IRONFORGE_E31_FROZEN_OUTPUT: output };
  const result = run(file, cwd, env);
  assert.equal(result.status, 0, result.stderr);
  const generated = fs.readFileSync(path.join(cwd, 'coverage/i7e31/frozen-regression.spec.ts'), 'utf8');
  const assertions = text => text.split('\n').filter(line => /\bexpect\(/.test(line));
  assert.deepEqual(assertions(generated), assertions(original.toString()));
  assert(fs.readFileSync(path.join(cwd, 'tests/structured-personal-records-production.spec.ts')).equals(original));
  assert.equal(fs.readFileSync(path.join(reference, 'after-iphone.json'), 'utf8'), '{"synthetic":true}');
  fs.mkdirSync(output);
  fs.writeFileSync(path.join(output, 'after-iphone.json'), 'preserve');
  assert.notEqual(run(file, cwd, env).status, 0);
  assert.equal(fs.readFileSync(path.join(output, 'after-iphone.json'), 'utf8'), 'preserve');
});

test('configured HTTPS checker verifies TLS, exact payloads and blocked paths', async t => {
  const cwd = scratch(), tls = path.join(cwd, 'tls'), build = path.join(cwd, 'build');
  fs.mkdirSync(tls);
  fs.mkdirSync(path.join(build, 'review'), { recursive: true });
  const openssl = process.env.IRONFORGE_OPENSSL ?? (process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Portable Synthetic Test', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', 'key.pem', '-out', 'ca.pem'], { cwd: tls, stdio: 'pipe' });
  execFileSync(openssl, ['x509', '-in', 'ca.pem', '-outform', 'DER', '-out', 'activation-review-ca.cer'], { cwd: tls });
  fs.writeFileSync(path.join(build, 'index.html'), 'Synthetic build');
  fs.writeFileSync(path.join(build, 'review/manifest.json'), '{"synthetic":true}');
  const certificate = fs.readFileSync(path.join(tls, 'activation-review-ca.cer'));
  const secure = https.createServer({ key: fs.readFileSync(path.join(tls, 'key.pem')), cert: fs.readFileSync(path.join(tls, 'ca.pem')) }, (req, res) => {
    const payload = req.url === '/' ? fs.readFileSync(path.join(build, 'index.html'))
      : req.url === '/review/manifest.json' ? fs.readFileSync(path.join(build, 'review/manifest.json')) : null;
    res.writeHead(payload ? 200 : 404).end(payload ?? '');
  });
  const bootstrap = http.createServer((req, res) => res.end(certificate));
  await Promise.all([new Promise(r => secure.listen(0, '127.0.0.1', r)), new Promise(r => bootstrap.listen(0, '127.0.0.1', r))]);
  t.after(() => { secure.close(); bootstrap.close(); });
  const env = { ...process.env,
    IRONFORGE_E31_HTTPS_ORIGIN: `https://127.0.0.1:${secure.address().port}`,
    IRONFORGE_E31_CA_URL: `http://127.0.0.1:${bootstrap.address().port}/activation-review-ca.cer`,
    IRONFORGE_E31_TLS_DIRECTORY: tls, IRONFORGE_E31_BUILD_DIRECTORY: build,
    IRONFORGE_E31_HTTPS_RESULT: path.join(cwd, 'result.json'),
  };
  // Asynchronous child execution lets this process answer both local servers.
  const { spawn } = await import('node:child_process');
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script('check-i7e31-https.mjs')], { cwd, env });
    let stderr = '';
    child.stderr.on('data', b => { stderr += b; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stderr }));
  });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(fs.readFileSync(env.IRONFORGE_E31_HTTPS_RESULT));
  assert.equal(report.certificateVerifiedUsingLocalCA, true);
  assert.equal(report.sourceAndPrivateKeysBlocked, true);
  assert.equal(report.currentCleanBuildExact, true);
  const missing = run(script('check-i7e31-https.mjs'), cwd, { IRONFORGE_E31_HTTPS_ORIGIN: '' });
  assert.notEqual(missing.status, 0);
});
