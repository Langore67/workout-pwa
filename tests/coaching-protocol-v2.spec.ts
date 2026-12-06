import { test, expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { DEFAULT_AI_COACHING_PROTOCOL, AI_COACHING_PROTOCOL_VERSION } from '../src/domain/coaching/aiCoachingProtocol';
import { LEGACY_AI_COACHING_DEFAULTS } from '../src/domain/coaching/legacyCoachingProtocolDefaults';

test('the complete supplied V2.0 body remains verbatim and separate from the return contract', () => {
  expect(AI_COACHING_PROTOCOL_VERSION).toBe('2.0');
  // Digest of the supplied Sections 1–4 plus Sections 5–12, joined by one blank line.
  expect(createHash('sha256').update(DEFAULT_AI_COACHING_PROTOCOL).digest('hex')).toBe('45b5e878ef9963e0fdd493e231ac180c1db3590f813bfeb8f87edfd3e733f876');
  expect([...DEFAULT_AI_COACHING_PROTOCOL.matchAll(/^## (\d+)\. (.+)$/gm)].map(match => match[0])).toEqual([
    '## 1. Coaching Role',
    '## 2. Evidence and Historical Context',
    '## 3. Workout Planning',
    '## 4. Interactive Workout Coaching',
    '## 5. Running Workout Record',
    '## 6. Structured Training Intent',
    '## 7. Technique and Execution Quality',
    '## 8. Adaptive Coaching and Progression',
    '## 9. Qualitative Observations and Learnings',
    '## 10. Workout Completion',
    '## 11. IronForge V2 Workout Return',
    '## 12. Communication Style',
  ]);
  expect(DEFAULT_AI_COACHING_PROTOCOL.endsWith('Your role is to help me make better training decisions, not simply agree with me.')).toBe(true);
  expect(DEFAULT_AI_COACHING_PROTOCOL).not.toMatch(/IF WORKOUT VERSION 2 RETURN CONTRACT|Format Version: 2/);
});

test.beforeEach(async ({ page }) => {
  await page.route('**/__protocol-v2', route => route.fulfill({ contentType: 'text/html', body: 'Synthetic protocol acceptance' }));
  await page.goto('/__protocol-v2');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    await db.templates.add({ id: 'protocol-test', name: 'SYNTHETIC protocol acceptance', createdAt: 1 });
    await db.sessions.add({ id: 'retained-session', templateName: 'SYNTHETIC retained workout', startedAt: 1, endedAt: 2 });
    await db.app_meta.put({ key: 'protocol-test-unrelated', valueJson: '"retain unchanged"', updatedAt: 1 });
  });
});

const protocolRow = (page: Page) => page.evaluate(async () => {
  const { db } = await import('/src/db.ts');
  return db.app_meta.get('ai.coaching.protocol.v1');
});
const readProtocol = (page: Page) => page.evaluate(async () => (await import('/src/domain/coaching/aiCoachingProtocol.ts')).getAICoachingProtocol());
async function openAdvanced(page: Page) {
  await page.goto('/');
  const card = page.getByTestId('gym-coach-handoff');
  await card.getByRole('button', { name: 'Advanced / Preview', exact: true }).click();
  await expect(card.getByLabel('Coaching instructions', { exact: true })).toBeEnabled();
  return card;
}

test('fresh installation uses V2.0 without device configuration or writes to workout records', async ({ page }) => {
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
  });
  expect(await protocolRow(page)).toBeUndefined();
  const result = await readProtocol(page);
  expect(result).toEqual({ protocolVersion: '2.0', instructionText: DEFAULT_AI_COACHING_PROTOCOL, updatedAt: 0 });
  expect(await protocolRow(page)).toBeUndefined();
  const card = await openAdvanced(page);
  await expect(card).toContainText('Application default protocol: v2.0');
  await expect(card.getByTestId('coaching-protocol-source')).toHaveText('Application-default instructions');
  await expect(card.getByLabel('Coaching instructions', { exact: true })).toHaveValue(DEFAULT_AI_COACHING_PROTOCOL);
});

for (const previous of LEGACY_AI_COACHING_DEFAULTS) test(`exact shipped v${previous.protocolVersion} default upgrades once and preserves unrelated records`, async ({ page }) => {
  await page.evaluate(async previous => {
    const { db } = await import('/src/db.ts');
    await db.app_meta.put({ key: 'ai.coaching.protocol.v1', valueJson: JSON.stringify({ ...previous, updatedAt: 1 }), updatedAt: 1 });
  }, previous);
  expect(await readProtocol(page)).toMatchObject({ protocolVersion: '2.0', instructionText: DEFAULT_AI_COACHING_PROTOCOL });
  const upgraded = await protocolRow(page);
  expect(upgraded!.updatedAt).toBeGreaterThan(1);
  expect(JSON.parse(upgraded!.valueJson)).toMatchObject({ protocolVersion: '2.0', instructionText: DEFAULT_AI_COACHING_PROTOCOL });
  await readProtocol(page);
  expect(await protocolRow(page)).toEqual(upgraded);
  const other = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    return { sessions: await db.sessions.toArray(), unrelated: await db.app_meta.get('protocol-test-unrelated') };
  });
  expect(other.sessions).toEqual([{ id: 'retained-session', templateName: 'SYNTHETIC retained workout', startedAt: 1, endedAt: 2 }]);
  expect(other.unrelated).toEqual({ key: 'protocol-test-unrelated', valueJson: '"retain unchanged"', updatedAt: 1 });
});

test('custom, near-match, unknown-version and ambiguous rows are never overwritten', async ({ page }) => {
  const previous = LEGACY_AI_COACHING_DEFAULTS[1];
  const cases = [
    { protocolVersion: '1.3', instructionText: '  My custom instructions.\nPreserve literal é🙂 and trailing spaces.  ', updatedAt: 10 },
    { ...previous, instructionText: previous.instructionText + '\n', updatedAt: 10 },
    { ...previous, instructionText: previous.instructionText.replace('evidence-informed', 'evidence informed'), updatedAt: 10 },
    { ...previous, protocolVersion: 'unknown', updatedAt: 10 },
    { instructionText: previous.instructionText, updatedAt: 10 },
    { ...previous, futureMetadata: 'unrecognized shape', updatedAt: 10 },
    { ...LEGACY_AI_COACHING_DEFAULTS[2], instructionText: LEGACY_AI_COACHING_DEFAULTS[2].instructionText + '\nMy customization.', updatedAt: 10 },
    { ...LEGACY_AI_COACHING_DEFAULTS[2], instructionText: LEGACY_AI_COACHING_DEFAULTS[2].instructionText + '\n', updatedAt: 10 },
  ];
  for (const saved of cases) {
    await page.evaluate(async saved => {
      const { db } = await import('/src/db.ts');
      await db.app_meta.put({ key: 'ai.coaching.protocol.v1', valueJson: JSON.stringify(saved), updatedAt: 10 });
    }, saved);
    const before = await protocolRow(page);
    expect((await readProtocol(page)).instructionText).toBe(saved.instructionText);
    expect(await protocolRow(page)).toEqual(before);
  }
  for (const valueJson of ['not JSON', '{"instructionText":"   ","protocolVersion":"1.3"}', '{"instructionText":null}']) {
    await page.evaluate(async valueJson => {
      const { db } = await import('/src/db.ts');
      await db.app_meta.put({ key: 'ai.coaching.protocol.v1', valueJson, updatedAt: 10 });
    }, valueJson);
    const before = await protocolRow(page);
    expect((await readProtocol(page)).instructionText).toBe(DEFAULT_AI_COACHING_PROTOCOL);
    expect(await protocolRow(page)).toEqual(before);
  }
});

test('a concurrent custom save is not lost during legacy default upgrade', async ({ page }) => {
  const result = await page.evaluate(async previous => {
    const { db } = await import('/src/db.ts');
    const protocol = await import('/src/domain/coaching/aiCoachingProtocol.ts');
    await db.app_meta.put({ key: protocol.AI_COACHING_PROTOCOL_META_KEY, valueJson: JSON.stringify({ ...previous, updatedAt: 1 }), updatedAt: 1 });
    await Promise.all([protocol.getAICoachingProtocol(), protocol.setAICoachingProtocol('Concurrent custom instructions')]);
    return protocol.getAICoachingProtocol();
  }, LEGACY_AI_COACHING_DEFAULTS[1]);
  expect(result.instructionText).toBe('Concurrent custom instructions');
});

test('custom edits persist through reload and Reset to Default restores V2.0', async ({ page }) => {
  let card = await openAdvanced(page);
  const custom = '  Synthetic custom coaching instructions.\nPreserve my wording.  ';
  await card.getByLabel('Coaching instructions', { exact: true }).fill(custom);
  await expect(card).toContainText('Unsaved changes');
  await card.getByRole('button', { name: 'Save Instructions', exact: true }).click();
  await expect(card.getByRole('status')).toHaveText('Instructions saved.');
  await page.reload();
  await card.getByRole('button', { name: 'Advanced / Preview', exact: true }).click();
  await expect(card.getByLabel('Coaching instructions', { exact: true })).toHaveValue(custom);
  await expect(card.getByTestId('coaching-protocol-source')).toHaveText('Customized instructions');
  page.once('dialog', dialog => dialog.accept());
  await card.getByRole('button', { name: 'Reset to Default', exact: true }).click();
  await expect(card.getByRole('status')).toHaveText('Instructions reset to the default.');
  await expect(card.getByTestId('coaching-protocol-source')).toHaveText('Application-default instructions');
  await expect(card.getByLabel('Coaching instructions', { exact: true })).toHaveValue(DEFAULT_AI_COACHING_PROTOCOL);
  expect((await readProtocol(page)).protocolVersion).toBe('2.0');
});

test('standalone copy excludes context while the complete Handoff retains the canonical V2 contract', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as any).__protocolCopy = text; } } }));
  const card = await openAdvanced(page);
  const custom = 'Use only my synthetic coaching preferences.';
  await card.getByLabel('Coaching instructions', { exact: true }).fill(custom);
  await card.getByLabel("Today's session note").fill('SYNTHETIC session-only note');
  await card.getByRole('button', { name: 'Copy Coaching Instructions', exact: true }).click();
  await expect(card.getByRole('status')).toHaveText('Coaching instructions copied.');
  expect(await page.evaluate(() => (window as any).__protocolCopy)).toBe(custom);
  await expect(card.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true })).toBeEnabled();
  await card.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true }).click();
  const handoff = await page.evaluate(() => (window as any).__protocolCopy);
  const contract = await page.evaluate(async () => (await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts')).getGymCoachReturnInstructions());
  expect(handoff).toBe(await card.getByLabel('Gym Coach Handoff preview').inputValue());
  expect(handoff).toContain('COACHING INSTRUCTIONS\n' + custom);
  expect(handoff).toContain('TODAY\n');
  expect(handoff).toContain('SYNTHETIC session-only note');
  expect(handoff).toContain('COACH CONTEXT\nIronForge Coach Export');
  expect(handoff.endsWith(contract + '\n')).toBe(true);
  expect(handoff.split(contract)).toHaveLength(2);
});

test('standalone copy failure gives manual-copy feedback', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('Denied'); } } });
    document.execCommand = () => false;
  });
  const card = await openAdvanced(page);
  await card.getByRole('button', { name: 'Copy Coaching Instructions', exact: true }).click();
  await expect(card.getByRole('alert')).toContainText('Select the coaching instructions above and copy them manually');
  await expect(card.getByLabel('Coaching instructions', { exact: true })).toBeVisible();
});

test('all 12 default sections remain identical in the effective default, editor, clipboard and Handoff', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as any).__protocolCopy = text; } } }));
  const card = await openAdvanced(page);
  const editor = card.getByLabel('Coaching instructions', { exact: true });
  expect((await readProtocol(page)).instructionText).toBe(DEFAULT_AI_COACHING_PROTOCOL);
  await expect(editor).toHaveValue(DEFAULT_AI_COACHING_PROTOCOL);
  expect(await editor.getAttribute('maxlength')).toBeNull();
  await card.getByRole('button', { name: 'Copy Coaching Instructions', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__protocolCopy)).toBe(DEFAULT_AI_COACHING_PROTOCOL);
  await expect(card.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true })).toBeEnabled();
  await card.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true }).click();
  const handoff = await page.evaluate(() => (window as any).__protocolCopy as string);
  expect(handoff).toBe(await card.getByLabel('Gym Coach Handoff preview').inputValue());
  expect(handoff.split('COACHING INSTRUCTIONS\n')[1].split('\n\n---\n\nTODAY\n')[0]).toBe(DEFAULT_AI_COACHING_PROTOCOL);
  const contract = await page.evaluate(async () => (await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts')).getGymCoachReturnInstructions());
  expect(handoff.endsWith(contract + '\n')).toBe(true);
});

for (const [kind, custom] of [
  ['customized', '  Synthetic backup instructions é🙂\nKeep exact leading and trailing spaces.  '],
  ['complete 12-section default', DEFAULT_AI_COACHING_PROTOCOL],
] as const) test(`real backup download and restore preserve ${kind} instructions and unrelated records exactly`, async ({ page }) => {
  await page.evaluate(async custom => (await import('/src/domain/coaching/aiCoachingProtocol.ts')).setAICoachingProtocol(custom), custom);
  const before = await protocolRow(page);
  const downloaded = page.waitForEvent('download');
  await page.evaluate(async () => (await import('/src/dbBackup.ts')).backupDbToDownload());
  const download = await downloaded;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  expect(JSON.parse(text).tables.app_meta.find((row: any) => row.key === 'ai.coaching.protocol.v1')).toEqual(before);
  await page.evaluate(async text => {
    await (await import('/src/domain/coaching/aiCoachingProtocol.ts')).setAICoachingProtocol('Temporary replacement');
    await (await import('/src/dbBackup.ts')).restoreDbFromJsonText(text);
  }, text);
  expect(await protocolRow(page)).toEqual(before);
  expect((await readProtocol(page)).instructionText).toBe(custom);
  const unrelated = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    return { sessions: await db.sessions.toArray(), row: await db.app_meta.get('protocol-test-unrelated') };
  });
  expect(unrelated.sessions).toEqual(JSON.parse(text).tables.sessions);
  expect(unrelated.row).toEqual({ key: 'protocol-test-unrelated', valueJson: '"retain unchanged"', updatedAt: 1 });
  const card = await openAdvanced(page);
  await expect(card.getByLabel('Coaching instructions', { exact: true })).toHaveValue(custom);
});

for (const width of [320, 390]) test(`mobile ${width}px protocol editor and copy controls remain usable`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  const card = await openAdvanced(page);
  const copy = card.getByRole('button', { name: 'Copy Coaching Instructions', exact: true });
  await copy.scrollIntoViewIfNeeded();
  const bounds = await copy.boundingBox();
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`protocol-v2-${width}.png`), fullPage: true });
});
