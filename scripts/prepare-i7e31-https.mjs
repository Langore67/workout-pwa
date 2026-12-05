import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const address = process.argv[2] ?? Object.values(os.networkInterfaces()).flat().find(i => i?.family === 'IPv4' && !i.internal && /^192\.168\./.test(i.address))?.address;
if (!address || !/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) throw new Error('Supply this PC’s trusted LAN IPv4 address.');
const openssl = 'C:/Program Files/Git/usr/bin/openssl.exe';
if (!fs.existsSync(openssl)) throw new Error('Git for Windows OpenSSL is required.');
const dir = path.resolve('coverage/i7e31/tls');
fs.mkdirSync(dir, { recursive: true });
// Never replace a CA that may already have been installed on a test phone.
if (fs.existsSync(`${dir}/ca-key.pem`)) throw new Error('Review CA already exists; preserve it or prepare a new explicitly named acceptance workspace.');
const run = args => execFileSync(openssl, args, { cwd: dir, stdio: 'pipe' });
run(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '30', '-subj', '/CN=IronForge Local Acceptance CA', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-keyout', 'ca-key.pem', '-out', 'ca.pem']);
run(['req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=IronForge Local Acceptance', '-keyout', 'server-key.pem', '-out', 'server.csr']);
fs.writeFileSync(`${dir}/server.ext`, `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:${address},IP:127.0.0.1,DNS:localhost\n`);
run(['x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca-key.pem', '-CAcreateserial', '-days', '14', '-sha256', '-extfile', 'server.ext', '-out', 'server.pem']);
run(['x509', '-in', 'ca.pem', '-outform', 'DER', '-out', 'activation-review-ca.cer']);
run(['verify', '-CAfile', 'ca.pem', '-verify_ip', address, 'server.pem']);
const publicDir = path.resolve('coverage/i7e31/enabled/review');
fs.mkdirSync(publicDir, { recursive: true });
fs.copyFileSync(`${dir}/activation-review-ca.cer`, `${publicDir}/activation-review-ca.cer`);
const details = { address, httpsUrl: `https://${address}:5195`, caDownload: `http://${address}:5197/activation-review-ca.cer`,
  caFingerprint: run(['x509', '-in', 'ca.pem', '-noout', '-fingerprint', '-sha256']).toString().trim(),
  serverCertificate: run(['x509', '-in', 'server.pem', '-noout', '-dates', '-ext', 'subjectAltName']).toString().trim(),
  trustedOnIphone: false, productionDeployed: false };
fs.writeFileSync('coverage/i7e31/https-environment.json', JSON.stringify(details, null, 2));
console.log(JSON.stringify(details, null, 2));
