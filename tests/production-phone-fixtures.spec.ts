import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

async function records(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open('workout_mvp_db'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const result: Record<string, any[]> = {};
    for (const name of Array.from(db.objectStoreNames)) result[name] = await new Promise<any[]>((resolve, reject) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    db.close(); return result;
  });
}
for (const kind of ['representative', 'historical']) test(`clean production ${kind} fixture: restore, complete handoff and V2 UI round trip`, async ({ page }, info) => {
  test.skip(process.env.IRONFORGE_E31_PHONE_FIXTURES !== '1', 'Private fixture audit: explicitly set IRONFORGE_E31_PHONE_FIXTURES=1.');
  test.setTimeout(180000);
  const dir = 'coverage/i7e31/enabled/review';
  const fixture = JSON.parse(fs.readFileSync(`${dir}/${kind}.json`, 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(`${dir}/manifest.json`, 'utf8'));
  const item = manifest.results.find((r: any) => r.kind === kind);
  const startedAt = Date.now();
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as any).__acceptanceCopy = text; } } }));
  await page.goto('http://127.0.0.1:5198/export');
  page.once('dialog', d => d.accept());
  await Promise.all([
    page.waitForEvent('load'),
    page.locator('input[type=file][accept="application/json"]').setInputFiles(`${dir}/${kind}.json`),
  ]);
  const restoredAt = Date.now();
  await page.goto('http://127.0.0.1:5198/');
  const card = page.getByTestId('gym-coach-handoff');
  await card.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true }).click();
  await expect(card.getByRole('status')).toContainText('Gym Coach Handoff copied');
  const copiedAt = Date.now();
  const text: string = await page.evaluate(() => (window as any).__acceptanceCopy);
  await card.getByRole('button', { name: 'Advanced / Preview', exact: true }).click();
  expect(text).toBe(await card.getByLabel('Gym Coach Handoff preview').inputValue());
  expect(text).toContain('IRONFORGE GYM COACH HANDOFF');
  expect(text).toContain('encoding=structured_compact_2');
  expect(text).toContain('Verbatim é🙂');
  expect(text).toContain('IF WORKOUT VERSION 2 RETURN CONTRACT');
  expect(text.trimEnd().endsWith('test 100x3\n```')).toBe(true);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) expect(text).toContain(`phone-${kind}-probe-${i}-${j}`);
  const before = await records(page);
  for (const name of Object.keys(fixture.tables).filter(n => !['appLogs', 'app_meta'].includes(n))) expect(before[name], name).toEqual(fixture.tables[name]);
  const saved = before.app_meta.find((r: any) => r.key === 'ai.coaching.protocol.v1');
  const chosen = item.chosen[0];
  await page.goto('http://127.0.0.1:5198/import-workout-v2');
  const v2 = 'IF Workout\nFormat Version: 2\nSession: Clean production UI return\nDate: 2026-12-04\nReturned heading\nObjective: Technique\nwork 45x5 @2 | Literal é🙂\npractice 0x4\nSession Notes:\n  preserve literal notes  ';
  await page.getByLabel('Completed V2 workout', { exact: true }).fill(v2);
  await page.getByRole('combobox', { name: 'Exercise for occurrence 1', exact: true }).selectOption(chosen.exerciseId);
  await page.getByRole('combobox', { name: 'Track for occurrence 1', exact: true }).selectOption(chosen.trackId);
  await page.getByRole('button', { name: 'Preview completed workout', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Read-only preview', exact: true })).toBeVisible();
  const preview = await records(page);
  expect(preview).toEqual(before);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Import completed workout', exact: true }).click();
  await expect(page.getByTestId('session-complete-ready')).toBeVisible();
  const after = await records(page);
  const session = after.sessions.find((s: any) => s.templateName === 'Clean production UI return');
  expect(session.notes).toBe('  preserve literal notes  ');
  expect(after.sets.filter((s: any) => s.sessionId === session.id)).toHaveLength(2);
  expect(after.trackPrs).toEqual(before.trackPrs);
  expect(after.app_meta.find((r: any) => r.key === 'ai.coaching.protocol.v1')).toEqual(saved);
  for (const name of Object.keys(before).filter(n => !['appLogs', 'app_meta'].includes(n))) {
    const key = (r: any) => name === 'trackPrs' ? r.trackId : r.id ?? r.key;
    const byId = new Map(after[name].map((r: any) => [key(r), r]));
    expect(before[name].map(r => byId.get(key(r))), name).toEqual(before[name]);
  }
  const output = path.join(process.env.TEMP!, 'ironforge-i7e31-review', 'physical-iphone');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, `${kind}-compiled-${info.project.name}-handoff.txt`), text);
  fs.writeFileSync(`coverage/i7e31/phone-${kind}-${info.project.name}.json`, JSON.stringify({ cleanProductionBuild: true, sourceBackupExportedAt: manifest.sourceBackupExportedAt,
    restoreMs: restoredAt - startedAt, startToCopyMs: copiedAt - restoredAt, totalMs: Date.now() - startedAt,
    characters: text.length, utf8Bytes: Buffer.byteLength(text), handoffSha256: createHash('sha256').update(text).digest('hex'),
    clipboardApiEqualsPreview: true, completeTail: true, structuredRows: 18, unicodeExact: true, v2PreviewReadOnly: true, importedOnce: true, originalRecordsAndPRsExact: true,
    physicalDeviceAcceptance: 'Outstanding; clipboard API interception does not establish native paste or submission.' }, null, 2));
});
