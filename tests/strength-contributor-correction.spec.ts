import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const NOW = Date.parse('2026-11-27T13:51:00.000Z');
const FILE = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
const HASH = '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39';
const DIRECTORY = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d41-review';
const hash = () => createHash('sha256').update(fs.readFileSync(FILE)).digest('hex').toUpperCase();
test('frozen contributor identity reconciliation and protected analytical evidence', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_I7D41_PHASE, 'Opt-in private backup audit.');
  test.setTimeout(900000); expect(hash()).toBe(HASH);
  const phase = process.env.IRONFORGE_I7D41_PHASE!;
  await page.route('**/__d41', r => r.fulfill({ contentType: 'text/html', body: '<html>Isolated contributor audit</html>' }));
  await page.goto('/__d41');
  page.on('console', message => { if (message.text().startsWith('D41')) console.log(message.text()); });
  const result = await page.evaluate(async ({ backup, now, phase }) => {
    const { db } = await import('/src/db.ts');
    const strength = await import('/src/strength/Strength.ts');
    const current = await import('/src/strength/strengthContributors.ts');
    const baseline = await import('/coverage/i7d41-baseline/strengthContributors.ts');
    const { resolvePerformedSetIntent } = await import('/src/domain/sets/performedSetIntent.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) { console.log(`D41 restore ${table.name}`); await table.clear(); const rows = backup.tables[table.name] ?? []; for (let i = 0; i < rows.length; i += 200) await table.bulkPut(rows.slice(i, i + 200)); } });
    console.log('D41 records');
    const records = async () => JSON.stringify(Object.fromEntries(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()]))));
    const before = await records(), input = { ...backup.tables, asOf: now };
    let ledger: any;
    const score = await strength.computeStrengthIndexAt(now, 28, { onEvidence: evidence => ledger = evidence });
    console.log('D41 score');
    const oldIds: string[] = [], ids: string[] = [];
    const oldDisplay = baseline.buildStrengthPatternContributors(input, score.bodyweight, { nowMs: now, onIncludedSet: id => oldIds.push(id) });
    const display = current.buildStrengthPatternContributors(input, score.bodyweight, { nowMs: now, scoringEvidence: ledger, onIncludedSet: id => ids.push(id) });
    const actual = new Map(ledger.observations.map((row: any) => [row.setId, row]));
    const rows = [...new Set([...oldIds, ...actual.keys()])].map(id => {
      const set = input.sets.find((row: any) => row.id === id), track = input.tracks.find((row: any) => row.id === set.trackId);
      const exercise = input.exercises.find((row: any) => row.id === track.exerciseId), session = input.sessions.find((row: any) => row.id === set.sessionId);
      const observation: any = actual.get(id), intent = resolvePerformedSetIntent(set, track);
      const setAt = Number(set.completedAt ?? set.performedAt ?? set.loggedAt ?? set.createdAt ?? set.updatedAt ?? set.date ?? set.timestamp);
      return { setId: id, exerciseId: observation?.exerciseId ?? exercise?.id, exerciseName: exercise?.name, sessionId: set.sessionId, trackId: set.trackId,
        pattern: observation?.pattern ?? Object.entries(oldDisplay).find(([, entries]) => entries.some(entry => entry.label === exercise?.name))?.[0] ?? exercise?.movementPattern, storedSetType: set.setType, resolvedPerformedIntent: intent,
        timestamps: { setAt, sessionStartedAt: session?.startedAt, sessionEndedAt: session?.endedAt, windowStartAt: ledger.windowStartAt, windowEndAt: now },
        calculationIncluded: actual.has(id), previousDisplayIncluded: oldIds.includes(id), displayIncluded: ids.includes(id),
        calculationReason: actual.has(id) ? 'admitted_by_canonical_calculation' : intent === 'technique' ? 'legacy_technique_exclusion' : setAt < ledger.windowStartAt || setAt > now ? 'outside_set_timestamp_window' : 'other_canonical_exclusion',
        previousDisplayReason: oldIds.includes(id) ? 'stored_working_completed_measurements_and_session_window' : 'not_in_legacy_display',
        displayReason: phase === 'before' ? 'legacy_stored_type_and_session_window_rules' : ids.includes(id) ? 'canonical_ledger_observation' : 'absent_from_canonical_ledger' };
    });
    let protectedEvidence: any;
    if (phase === 'after') {
      const oldNow = Date.now; Date.now = () => now;
      try {
        const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
        const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
        const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
        const { formatCoachReportText } = await import('/src/lib/coachReport/formatCoachReportText.ts');
        const metrics = await buildCoachExportMetrics(), state = buildCoachStateFromExportMetrics(metrics);
        const report = buildCoachReport({ metrics, coachState: state, generatedAt: now });
        const traces: any[] = [];
        const trend = await strength.computeStrengthTrend(52, 28, { onEvidence: evidence => traces.push(evidence) });
        let priorLedger: any;
        const prior = await strength.computeStrengthIndexAt(now - 14 * 86400000, 28, { onEvidence: evidence => priorLedger = evidence });
        protectedEvidence = { metrics, state, report, text: formatCoachReportText(report), trend, current: score, prior, traces, priorLedger };
      } finally { Date.now = oldNow; }
    }
    return { score, ledger, oldDisplay, display, oldIds, ids, rows, protectedEvidence,
      recordsUnchanged: before === await records(), historicalSetCount: input.sets.length,
      techniqueRecords: input.sets.filter((set: any) => resolvePerformedSetIntent(set, input.tracks.find((track: any) => track.id === set.trackId)) === 'technique').length,
      newMetadata: input.sets.filter((set: any) => set.trainingIntent !== undefined).length + input.sessionItems.filter((item: any) => item.trainingIntent !== undefined).length };
  }, { backup: JSON.parse(fs.readFileSync(FILE, 'utf8')), now: NOW, phase });
  expect(result.ledger.observations).toHaveLength(170); expect(result.oldIds).toHaveLength(193);
  const extras = result.rows.filter(row => row.previousDisplayIncluded && !row.calculationIncluded);
  expect(extras.filter(row => row.calculationReason === 'legacy_technique_exclusion')).toHaveLength(12);
  expect(extras.filter(row => row.calculationReason === 'outside_set_timestamp_window')).toHaveLength(11);
  expect(result.rows.every(row => ['push', 'pull', 'squat', 'hinge'].includes(row.pattern))).toBe(true);
  expect(result.rows.filter(row => row.calculationIncluded && !row.previousDisplayIncluded)).toEqual([]);
  expect(result.ids.slice().sort()).toEqual((phase === 'before' ? result.oldIds : result.ledger.observations.map((row: any) => row.setId)).slice().sort());
  expect(result.recordsUnchanged).toBe(true); expect(result.historicalSetCount).toBe(5608); expect(result.techniqueRecords).toBe(89); expect(result.newMetadata).toBe(0);
  if (phase === 'after') {
    const baseline = JSON.parse(fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d3-review/invariance-${info.project.name}.json`, 'utf8'));
    for (const key of ['metrics', 'state', 'report', 'text', 'trend', 'current', 'prior']) expect(JSON.stringify(result.protectedEvidence[key]), key).toBe(JSON.stringify(baseline[key]));
    expect(result.protectedEvidence.traces).toEqual(baseline.strengthAudit.traces.slice(0, 52));
    expect(result.ledger).toEqual(baseline.strengthAudit.traces[52]);
    expect(result.protectedEvidence.priorLedger).toEqual(baseline.strengthAudit.traces[53]);
  }
  fs.mkdirSync(DIRECTORY, { recursive: true });
  fs.writeFileSync(`${DIRECTORY}/${phase}-${info.project.name}.json`, JSON.stringify(result, null, 2));
  expect(hash()).toBe(HASH);
});

test('frozen Performance details screenshots and expansion/collapse', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_I7D41_PHASE, 'Opt-in private backup screenshots.'); test.setTimeout(900000);
  const phase = process.env.IRONFORGE_I7D41_PHASE!;
  await page.route('**/__d41-ui', r => r.fulfill({ contentType: 'text/html', body: '<html>Isolated screenshot restore</html>' }));
  await page.goto('/__d41-ui');
  await page.evaluate(async backup => { const { db } = await import('/src/db.ts'); await db.open(); await db.transaction('rw', db.tables, async () => { for (const table of db.tables) { await table.clear(); const rows = backup.tables[table.name] ?? []; for (let i = 0; i < rows.length; i += 200) await table.bulkPut(rows.slice(i, i + 200)); } }); }, JSON.parse(fs.readFileSync(FILE, 'utf8')));
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.goto('/performance');
  await page.getByRole('button', { name: 'Hinge', exact: true }).click();
  const card = page.locator('.card').filter({ has: page.getByText('Included exercises', { exact: true }) }).last();
  await expect(card.getByText('Romanian Deadlift', { exact: true })).toBeVisible();
  const bounds = await card.evaluate(element => ({ content: element.scrollWidth, width: element.clientWidth, right: element.getBoundingClientRect().right }));
  expect(bounds.content).toBeLessThanOrEqual(bounds.width + 1);
  expect(bounds.right).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  fs.mkdirSync(DIRECTORY, { recursive: true });
  await card.screenshot({ path: `${DIRECTORY}/${phase}-details-${info.project.name}.png` });
  await page.screenshot({ path: `${DIRECTORY}/${phase}-performance-${info.project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Hinge', exact: true }).click();
  await expect(page.getByText('Included exercises', { exact: true })).toHaveCount(0);
});

test('frozen component subsets explain scoring observations without treating exercise values as additive shares', async ({ page }, info) => {
  test.skip(process.env.IRONFORGE_I7D41_PHASE !== 'after', 'Requires the completed after audit.');
  const audit = JSON.parse(fs.readFileSync(`${DIRECTORY}/after-${info.project.name}.json`, 'utf8'));
  const backup = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  await page.route('**/__component', route => route.fulfill({ contentType: 'text/html', body: '<html>Read-only formula explanation</html>' }));
  await page.goto('/__component');
  const evidence = await page.evaluate(async ({ ledger, exercises }) => {
    const { scoreStrengthSignalObservations } = await import('/src/strength/Strength.ts');
    const describe = (pattern: any, observations: any[]) => {
      const components = scoreStrengthSignalObservations(pattern, observations, ledger.bodyweight);
      return { components, scoringSetIds: observations.map(row => row.setId),
        topValueSetIds: observations.filter(row => row.scoredE1RM === components.topSet).map(row => row.setId),
        averageValueSetIds: observations.slice().sort((a, b) => b.workingValue - a.workingValue).slice(0, 3).map(row => row.setId),
        exposureSetIds: observations.filter(row => components.hardSets ? row.hardSet : true).map(row => row.setId),
        exposureBasis: components.hardSets ? 'hard_sets' : 'completed_scoring_observations',
        observationDates: observations.map(row => ({ setId: row.setId, at: row.at })),
        limitation: 'Top IDs include tied maximum values. Average IDs represent the selected top-three values in stable ledger order; equal-valued ties are interchangeable. Exposure counts are capped by the existing formula. Exercise scores are standalone, not additive pattern shares.' };
    };
    const patterns = ['squat', 'hinge', 'push', 'pull'].map(pattern => ({ pattern, ...describe(pattern, ledger.observations.filter((row: any) => row.pattern === pattern)) }));
    const groups = new Map<string, any[]>();
    for (const row of ledger.observations) { const key = JSON.stringify([row.pattern, row.exerciseId]); const group = groups.get(key) ?? []; group.push(row); groups.set(key, group); }
    const exerciseEvidence = [...groups.values()].map(rows => ({ exerciseId: rows[0].exerciseId, name: exercises.find((exercise: any) => exercise.id === rows[0].exerciseId)?.name, pattern: rows[0].pattern, ...describe(rows[0].pattern, rows) }));
    return { patterns, exercises: exerciseEvidence };
  }, { ledger: audit.ledger, exercises: backup.tables.exercises });
  for (const pattern of evidence.patterns) expect(pattern.components).toEqual(audit.score.patterns.find((row: any) => row.pattern === pattern.pattern));
  for (const exercise of evidence.exercises) expect(audit.display[exercise.pattern].find((row: any) => row.label === exercise.name)?.score).toBe(Math.round(exercise.components.normalized * 100) / 100);
  fs.writeFileSync(`${DIRECTORY}/components-${info.project.name}.json`, JSON.stringify(evidence, null, 2));
});
