import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { decodeStructuredTrainingEvidence } from './helpers/decodeStructuredTrainingEvidence';

const DIR = process.env.IRONFORGE_I7E22_DIRECTORY ?? 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e22a-review';
const NOW = Date.parse('2026-11-27T13:51:00Z');
const BACKUP = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';

test.beforeEach(async ({ page }) => {
  if (!process.env.IRONFORGE_I7E22A_BASELINE) return;
  // Read-only causal comparison: same fixture, timeout and assertions, replacing
  // only the two optimized modules with their preserved E.2.2 source modules.
  for (const [source, target] of [['lib/coachReport/formatStructuredTrainingEvidence', 'formatter'], ['domain/coaching/isolatedWorkoutReturnInstructions', 'instructions']]) {
    await page.route(`**/src/${source}.ts*`, async route => {
      console.log(`E22a preserved baseline module: ${target}`);
      const response = await route.fetch({ url: new URL(`/coverage/i7e22a-baseline/${target}.ts`, route.request().url()).href });
      await route.fulfill({ response });
    });
  }
});

test('compact structured facts reconstruct independently in adversarial and scaled browser workloads', async ({ page }, info) => {
  await page.route('**/__compact', r => r.fulfill({ contentType: 'text/html', body: 'Isolated compact evidence verification' }));
  await page.goto('/__compact');
  const results = [];
  for (const file of ['adversarial-source.json', 'modeled-week-source.json', 'modeled-lookback-source.json']) {
    const evidence = JSON.parse(fs.readFileSync(`${DIR}/${file}`, 'utf8'));
    const result = await page.evaluate(async evidence => {
      const { formatStructuredTrainingEvidence } = await import('/src/lib/coachReport/formatStructuredTrainingEvidence.ts');
      const before = JSON.stringify(evidence), at = performance.now();
      const text = formatStructuredTrainingEvidence(evidence).join('\n'), milliseconds = performance.now() - at;
      return { text, milliseconds, unchanged: before === JSON.stringify(evidence), deterministic: text === formatStructuredTrainingEvidence(evidence).join('\n') };
    }, evidence);
    expect(result.unchanged && result.deterministic).toBe(true);
    expect(decodeStructuredTrainingEvidence(result.text)).toEqual(evidence);
    const contexts = result.text.split('\n').filter(l => /^CX\d+ = /.test(l)).length;
    if (file.includes('modeled')) expect(contexts).toBe(3);
    results.push({ file, rows: evidence.rows.length, characters: result.text.length, contexts, serializeMs: result.milliseconds, independentReconstructionExact: true });
  }
  fs.writeFileSync(`${DIR}/browser-codec-${info.project.name}.json`, JSON.stringify(results, null, 2));
});

// Fresh browser context per dataset: restoring a different DB beneath already
// loaded analytical modules must not contaminate the consumer fixture with caches.
for (const historicalFixture of [false, true]) test(`complete ${historicalFixture ? 'historical' : 'representative'} consumer handoff uses the actual persisted pipeline`, async ({ page }, info) => {
  test.setTimeout(180000);
  page.on('console', message => { if (message.text().startsWith('E22a consumer')) console.log(message.text()); });
  const backup = JSON.parse(fs.readFileSync(BACKUP, 'utf8'));
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.route('**/__consumer', r => r.fulfill({ contentType: 'text/html', body: 'Disposable consumer acceptance database' }));
  await page.goto('/__consumer');
  const result = await page.evaluate(async ({ backup, now, historicalFixture }) => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    const { canonicalTrainingExerciseId } = await import('/src/domain/sets/persistedTrainingIntent.ts');
    const { finalizeGymSessionWrites } = await import('/src/finalizeSession.ts');
    const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
    const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const { formatCoachExportText } = await import('/src/lib/coachExport/formatCoachExportText.ts');
    const { buildGymCoachHandoff } = await import('/src/domain/coaching/gymCoachHandoff.ts');
    const { getGymCoachReturnInstructions } = await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
    const { getAICoachingProtocol } = await import('/src/domain/coaching/aiCoachingProtocol.ts');
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    console.log('E22a consumer imports complete');
    await db.open();
    const exercises = backup.tables.exercises;
    const chosen: any[] = [], used = new Set<string>();
    for (const track of backup.tables.tracks) {
      if (track.trackingMode !== 'weightedReps' || track.trackType !== 'hypertrophy') continue;
      let id; try { id = canonicalTrainingExerciseId(track, exercises); } catch { continue; }
      const exercise = exercises.find((e: any) => e.id === id), pr = backup.tables.trackPrs.find((p: any) => p.trackId === track.id);
      if (!exercise || (exercise.metricMode && exercise.metricMode !== 'reps') || used.has(id) || !(pr?.bestWeightValue > 1)) continue;
      chosen.push({ track, exerciseId: id }); used.add(id); if (chosen.length === 6) break;
    }
    if (chosen.length !== 6) throw Error('Six explicit compatible existing fixture tracks required');
    const outputs = [];
    for (const historical of [historicalFixture]) {
      console.log(`E22a consumer restore historical=${historical}`);
      // Exercise the supported restore path, including validation, transaction,
      // restore order and audit log, rather than a second chunked restore helper.
      const tables = historical ? backup.tables : Object.fromEntries(Object.entries(backup.tables).map(([name, rows]) => [name, ['exercises', 'tracks', 'app_meta'].includes(name) ? rows : []]));
      await restoreDbFromJsonText(JSON.stringify({ ...backup, tables }));
      console.log(`E22a consumer restored historical=${historical}`);
      const historicalBefore = historical ? Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()]))) : null;
      const sessionId = historical ? 'e22a-historical-probe' : 'e22a-representative';
      await db.sessions.add({ id: sessionId, templateName: historical ? 'SYNTHETIC light consumer probe; historical context retained' : 'SYNTHETIC representative consumer workout', startedAt: now - 3600000, notes: 'Synthetic acceptance fixture only. Verbatim é🙂\nNever treat this probe as the user\'s actual workout.' });
      for (let i = 0; i < chosen.length; i++) {
        const { track } = chosen[i], occurrenceId = `${sessionId}-occ-${i}`;
        await db.sessionItems.add({ id: occurrenceId, sessionId, trackId: track.id, orderIndex: i, createdAt: now - 3600000 });
        await repo.setOccurrenceTrainingIntent(occurrenceId, { objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'unknown' } });
        for (let j = 0; j < 3; j++) {
          const override = j === 0 ? undefined : j === 1 ? { objective: 'technique_development' as const } : i % 2 ? { exposure: 'control' as const } : { objective: 'technique_development' as const, exposure: 'practice' as const };
          await repo.addTrainingIntentSet({ id: `${sessionId}-${i}-${j}`, sessionId, trackId: track.id, setType: 'working', weight: historical ? 0 : 45 + i * 10, reps: historical ? 1 : 8, rir: 2, createdAt: now - 3000000 + (i * 3 + j) * 60000, completedAt: now - 3000000 + (i * 3 + j) * 60000, notes: 'Distinct source note, identical wording.' }, occurrenceId, override);
        }
      }
      await finalizeGymSessionWrites(sessionId);
      console.log(`E22a consumer finalized historical=${historical}`);
      // A later default change must not replace any completed snapshot.
      await repo.setOccurrenceTrainingIntent(`${sessionId}-occ-0`, { objective: 'technique_development', exposure: 'productive', executionStandard: { kind: 'unknown' } });
      const metrics = await buildCoachExportMetrics(), state = buildCoachStateFromExportMetrics(metrics), report = buildCoachReport({ metrics, coachState: state, generatedAt: now });
      console.log(`E22a consumer metrics historical=${historical}`);
      const saved = await getAICoachingProtocol(), text = formatCoachExportText(metrics), instructions = getGymCoachReturnInstructions();
      const handoff = buildGymCoachHandoff({ coachingInstructions: saved.instructionText, todayIntent: { assignment: 'Consumer acceptance: synthetic probe, not real training', completed: true }, coachExportText: text, workoutReturnInstructions: instructions });
      const historicalAfter = historical ? Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()]))) : null;
      outputs.push({ historical, chosen, metrics, state, report, text, instructions, handoff, historicalBefore, historicalAfter });
      console.log(`E22a consumer ready historical=${historical}`);
    }
    return outputs;
  }, { backup, now: NOW, historicalFixture });
  const results = [];
  for (const output of result) {
    const name = output.historical ? 'historical' : 'representative';
    expect(decodeStructuredTrainingEvidence(output.text)).toEqual(output.metrics.structuredTrainingEvidence);
    expect(output.metrics.structuredTrainingEvidence!.rows).toHaveLength(18);
    expect(output.metrics.structuredTrainingEvidence!.rows[0].context?.objective).toBe('ordinary');
    expect(output.handoff.split(output.text.trim())).toHaveLength(2);
    if (output.historical) {
      for (const [table, before] of Object.entries(output.historicalBefore!)) {
        const after = (output.historicalAfter as any)[table];
        const identity = (row: any) => table === 'trackPrs' ? row.trackId : row.id ?? row.key;
        const byId = new Map(after.map((row: any) => [identity(row), row]));
        expect((before as any[]).map(record => byId.get(identity(record)))).toEqual(before);
      }
      expect(output.historicalBefore!.trackPrs).toHaveLength(223);
    }
    fs.writeFileSync(`${DIR}/consumer-${name}-${info.project.name}.txt`, output.handoff);
    fs.writeFileSync(`${DIR}/consumer-${name}-evidence-${info.project.name}.json`, JSON.stringify({ metrics: output.metrics, report: output.report, chosen: output.chosen }, null, 2));
    results.push({ name, rows: 18, characters: output.handoff.length, bytesUtf8: Buffer.byteLength(output.handoff), historicalRecordsPreserved: output.historical ? true : null });
  }
  const diagnostic = JSON.parse(fs.readFileSync(`${DIR}/roundtrip-${info.project.name}.json`, 'utf8'));
  fs.writeFileSync(`${DIR}/consumer-diagnostic-${info.project.name}.txt`, diagnostic.handoff);
  results.push({ name: 'diagnostic', rows: 7, characters: diagnostic.handoff.length, bytesUtf8: Buffer.byteLength(diagnostic.handoff), historicalRecordsPreserved: null });
  fs.writeFileSync(`${DIR}/consumer-handoffs-${historicalFixture ? 'historical' : 'representative'}-${info.project.name}.json`, JSON.stringify(results, null, 2));
});
