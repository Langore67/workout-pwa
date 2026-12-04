import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeCompactTrainingExposure } from './helpers/decodeCompactTrainingExposure';
import { expectedDaily } from './helpers/dailyExposureOracle';
const NOW = Date.parse('2026-11-27T13:51:00.000Z');
const FILE = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
const HASH = '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39';
const E21 = !!process.env.IRONFORGE_I7E21_AUDIT;
const E21A = !!process.env.IRONFORGE_I7E21A_AUDIT;
const E22 = !!process.env.IRONFORGE_I7E22_AUDIT;
const DIRECTORY = process.env.IRONFORGE_I7E22_DIRECTORY ?? `C:/Users/jeffa/AppData/Local/Temp/ironforge-${E22 ? 'i7e22' : E21A ? 'i7e21a' : E21 ? 'i7e21' : 'i7e1'}-review`;
const hash = () => createHash('sha256').update(fs.readFileSync(FILE)).digest('hex').toUpperCase();
test('frozen contributor identity reconciliation and protected analytical evidence', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_I7E1_AUDIT && !E21 && !E21A && !E22, 'Opt-in private backup audit.');
  test.setTimeout(900000); expect(hash()).toBe(HASH);
  const phase = 'after';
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
    const gym = await import('/src/progression.ts'), oldGym = await import('/coverage/i7e1-baseline/progression.ts');
    const savedNow = Date.now; Date.now = () => now;
    let gymReferences: any[], prSessions: any[] = [];
    try { gymReferences = await Promise.all([...new Set(input.sets.map((set: any) => set.trackId))].sort().map(async trackId => ({ trackId, baseline: await oldGym.getBestSessionLastNDays(trackId, 5), current: await gym.getBestSessionLastNDays(trackId, 5) }))); }
    finally { Date.now = savedNow; }
    const prs = await import('/src/prs.ts'), baselinePrs = await import('/coverage/i7e1-baseline/prs.ts');
    const savedPRNow = Date.now; Date.now = () => now;
    try { for (const session of input.sessions) {
      const baselineEvaluation = await baselinePrs.previewPRsForSession(session.id);
      const ids = baselineEvaluation.candidates.filter(row => row.eligible).map(row => row.setId), proposedRecords = baselineEvaluation.proposedRecords;
      const baselineHits = baselineEvaluation.hits;
      const evaluation = await prs.previewPRsForSession(session.id);
      prSessions.push({ sessionId: session.id, baselineIds: ids.sort(), candidateIds: evaluation.candidates.filter(row => row.eligible).map(row => row.setId).sort(), baselineHits, hits: evaluation.hits, baselineProposedRecords: proposedRecords, proposedRecords: evaluation.proposedRecords });
    } } finally { Date.now = savedPRNow; }
    const afterPRs = await db.trackPrs.toArray();
    const prRecords = input.trackPrs.map((before: any) => ({ trackId: before.trackId, before, after: afterPRs.find(after => after.trackId === before.trackId) }));
    return { prSessions, prRecords, gymReferences, score, ledger, oldDisplay, display, oldIds, ids, rows, protectedEvidence,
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
    const baseline = JSON.parse(fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-${E22 ? 'i7e21a' : E21A ? 'i7e21' : E21 ? 'i7e1' : 'i7d44'}-review/after-${info.project.name}.json`, 'utf8'));
    if (E21 || E21A) {
      const { text: currentText, ...currentEvidence } = result.protectedEvidence;
      const { text: baselineText, ...baselineEvidence } = baseline.protectedEvidence;
      expect(currentEvidence).toEqual(baselineEvidence);
      const section = (text: string) => text.slice(text.lastIndexOf('\nTraining Exposure\n') + 1, text.lastIndexOf('\nAerobic Base Exposure\n'));
      expect(decodeCompactTrainingExposure(section(currentText))).toEqual(E21A ? {scope:'daily_5_windows_v1',...expectedDaily(baselineEvidence.metrics.trainingExposureEvidence,baselineEvidence.report)} : baselineEvidence.metrics.trainingExposureEvidence);
      expect(decodeCompactTrainingExposure(section(baselineText))).toEqual(baselineEvidence.metrics.trainingExposureEvidence);
      expect(currentText.replace(section(currentText), 'EXPOSURE')).toBe(baselineText.replace(section(baselineText), 'EXPOSURE'));
      expect(baselineText).toHaveLength(E21A ? 82526 : 102275);
    } else expect(result.protectedEvidence).toEqual(baseline.protectedEvidence);
    expect(result.score).toEqual(baseline.score); expect(result.ledger).toEqual(baseline.ledger);
    expect(result.display).toEqual(baseline.display); expect(result.ids).toEqual(baseline.ids);
    expect(result.prRecords).toHaveLength(223);
    for (const row of result.prRecords) expect(row.after).toEqual(row.before);
    for (const row of result.prSessions) { expect(row.candidateIds, row.sessionId).toEqual(row.baselineIds); expect(row.hits, row.sessionId).toEqual(row.baselineHits); expect(row.proposedRecords, row.sessionId).toEqual(row.baselineProposedRecords); }
    for (const row of result.gymReferences) expect(row.current, row.trackId).toEqual(row.baseline);
  }
  fs.mkdirSync(DIRECTORY, { recursive: true });
  fs.writeFileSync(`${DIRECTORY}/${phase}-${info.project.name}.json`, JSON.stringify(result, null, 2));
  expect(hash()).toBe(HASH);
});
