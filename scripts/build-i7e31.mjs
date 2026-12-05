import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

// Local review artifacts only. No hosting environment or default build setting
// is changed. Audit builds expose compiled module entries for existing tests;
// those entries are never present in the clean phone acceptance build.
const variant = process.argv[2];
const configurations = {
  disabled: { activation: '0' }, missing: {}, enabled: { activation: '1' },
  'e2e-only': { e2e: '1' },
  'audit-enabled': { activation: '1', audit: true },
  'audit-disabled': { activation: '0', audit: true },
};
if (!Object.hasOwn(configurations, variant)) throw new Error('Choose disabled, missing, enabled, e2e-only, audit-enabled or audit-disabled.');
const config = configurations[variant];
delete process.env.VITE_STRUCTURED_TRAINING_ENABLED;
delete process.env.VITE_E2E;
if (config.activation !== undefined) process.env.VITE_STRUCTURED_TRAINING_ENABLED = config.activation;
if (config.e2e !== undefined) process.env.VITE_E2E = config.e2e;
const envDir = path.resolve('coverage/i7e31/empty-env');
fs.mkdirSync(envDir, { recursive: true });
// Optional local staging directory keeps the phone origin available while a
// replacement artifact compiles. It cannot redirect output outside this area.
const outputName = process.argv[3] ?? variant;
if (!/^[a-z][a-z0-9-]*$/.test(outputName)) throw new Error('Invalid local output name.');
const outDir = path.resolve(`coverage/i7e31/${outputName}`);
const input = { app: path.resolve('index.html') };
if (config.audit) {
  // Compile actual product modules in the same graph as the app, with identical
  // PROD/config values and shared singleton DB. Never serve source modules.
  const files = fs.readdirSync('tests').filter(f => f.endsWith('.spec.ts'));
  const paths = new Set(['src/db.ts', 'src/dbBackup.ts', 'src/domain/import/isolatedStructuredTrainingCapability.ts']);
  for (const file of files) {
    for (const match of fs.readFileSync(`tests/${file}`, 'utf8').matchAll(/['"]\/((?:src|tests|coverage)\/[^'"]+\.(?:ts|tsx))['"]/g)) paths.add(match[1]);
  }
  for (const file of paths) if (fs.existsSync(file)) input[`audit/${file.replace(/\.(ts|tsx)$/, '')}`] = path.resolve(file);
}
await build({ configFile: 'vite.config.ts', configLoader: 'runner', mode: 'production', envDir,
  build: { outDir, emptyOutDir: true, manifest: true,
    ...(config.audit ? { rollupOptions: { input, preserveEntrySignatures: 'strict' } } : {}) },
});
fs.writeFileSync(`${outDir}/review-build.json`, JSON.stringify({ variant, production: true,
  activation: config.activation ?? null, e2e: config.e2e ?? null,
  auditModuleEntries: !!config.audit, deployed: false }, null, 2));
