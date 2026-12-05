import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import vm from 'node:vm';
import { transform } from 'esbuild';

test('the existing capability root fails closed and keeps development and production configuration separate', async () => {
  const source = fs.readFileSync('src/domain/import/isolatedStructuredTrainingCapability.ts', 'utf8');
  for (const [env, enabled] of [
    [undefined, false], [{}, false],
    [{ DEV: true, PROD: false }, false],
    [{ DEV: true, PROD: false, VITE_STRUCTURED_TRAINING_ENABLED: '1' }, false],
    [{ DEV: true, PROD: false, VITE_E2E: '1', VITE_STRUCTURED_TRAINING_ENABLED: '0' }, true],
    [{ DEV: false, PROD: true }, false],
    [{ DEV: false, PROD: true, VITE_E2E: '1' }, false],
    [{ DEV: false, PROD: true, VITE_STRUCTURED_TRAINING_ENABLED: 'true' }, false],
    [{ DEV: false, PROD: true, VITE_STRUCTURED_TRAINING_ENABLED: '1' }, true],
    [{ DEV: false, PROD: true, VITE_STRUCTURED_TRAINING_ENABLED: '1', VITE_E2E: '1' }, true],
  ] as const) {
    const { code } = await transform(source, { loader: 'ts', format: 'cjs', define: { 'import.meta.env': env === undefined ? 'undefined' : JSON.stringify(env) } });
    const module = { exports: {} as { V2_ISOLATED_IMPORT_ENABLED?: boolean } };
    vm.runInNewContext(code, { module, exports: module.exports });
    expect(module.exports.V2_ISOLATED_IMPORT_ENABLED, JSON.stringify(env)).toBe(enabled);
  }
});

test('all clean production build variants omit test seeding and audit entries', ({}, info) => {
  test.skip(info.config.metadata.compiledReview !== true, 'Requires explicit compiled review configuration and prepared builds.');
  for (const variant of ['enabled', 'disabled', 'missing', 'e2e-only']) {
    const root = `coverage/i7e31/${variant}`;
    const manifest = JSON.parse(fs.readFileSync(`${root}/.vite/manifest.json`, 'utf8'));
    expect(Object.keys(manifest).some(k => k.startsWith('tests/') || k.startsWith('coverage/') || k === 'src/db.ts')).toBe(false);
    const scripts = fs.readdirSync(`${root}/assets`).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(`${root}/assets/${f}`, 'utf8')).join('\n');
    expect(scripts).not.toContain('E2E Template');
    expect(scripts).not.toContain('Test Exercise');
  }
});
