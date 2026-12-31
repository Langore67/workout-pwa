import { expect, test } from '@playwright/test';

const AS_OF = Date.parse('2026-12-30T18:00:00Z');

test('read-only reconciliation accounts for 24 working sets, 19 structured rows, warmups and unresolved context', async ({ page }) => {
  await page.route('**/__ifb043_reconciliation', route => route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1">reconciliation fixture' }));
  await page.goto('/__ifb043_reconciliation');
  const report = await page.evaluate(async asOf => {
    const { reconcileTrainingEvidenceForSession } = await import('/src/domain/training/trainingEvidenceReconciliation.ts');
    const session: any = { id: 'synthetic-session', startedAt: asOf - 7_200_000, endedAt: asOf - 3_600_000, templateName: 'Synthetic reconciliation' };
    const exercises: any[] = [];
    const tracks: any[] = [];
    const sets: any[] = [];
    const sessionItems: any[] = [];
    const designated = { objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'unknown' } };
    const addExercise = (id: string, name: string) => {
      exercises.push({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], metricMode: 'reps', category: 'Strength', createdAt: 1 });
      tracks.push({ id: `track-${id}`, exerciseId: id, displayName: name, trackType: 'strength', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 3, repMin: 6, repMax: 12, restSecondsDefault: 90, createdAt: 1 });
      return tracks[tracks.length - 1];
    };
    const addSet = (id: string, track: any, setType = 'working', structured = false) => {
      const set: any = { id, sessionId: session.id, trackId: track.id, setType, weight: 80, reps: 8, createdAt: asOf - 4_000_000 + sets.length, completedAt: asOf - 3_900_000 + sets.length };
      if (structured) {
        const itemId = `item-${id}`;
        sessionItems.push({ id: itemId, sessionId: session.id, trackId: track.id, orderIndex: sessionItems.length, createdAt: set.createdAt, trainingIntent: { contractVersion: '1.0.0', exerciseId: track.exerciseId, designation: designated } });
        set.sessionItemId = itemId;
        set.trainingIntent = { contractVersion: '1.0.0', occurrenceId: itemId, snapshot: { capturedAt: asOf - 3_800_000, operation: 'completion', context: { exerciseId: track.exerciseId, set: { setType }, track: { trackType: 'strength' }, performedExercise: designated } } };
      }
      sets.push(set);
    };

    const lat = addExercise('lat-pulldown', 'Lat Pulldown');
    const curl = addExercise('db-curl', 'DB Biceps Curl');
    const left = addExercise('left-lateral', 'Cable Lateral Raise Left');
    const right = addExercise('right-lateral', 'Cable Lateral Raise Right');
    const straightArm = addExercise('straight-arm', 'Straight Arm Cable Pulldown');
    const other = addExercise('structured-other', 'Structured Accessory');
    const legacy = addExercise('legacy-row', 'Legacy Row');
    for (let i = 0; i < 3; i++) addSet(`lat-${i + 1}`, lat, 'working', true);
    for (let i = 0; i < 2; i++) addSet(`curl-${i + 1}`, curl, 'working', true);
    addSet('left-side-set', left, 'working', true);
    addSet('right-side-set', right, 'working', true);
    for (let i = 0; i < 12; i++) addSet(`structured-${i + 1}`, i % 2 ? straightArm : other, 'working', true);
    for (let i = 0; i < 5; i++) addSet(`legacy-${i + 1}`, legacy);
    const unresolvedWarmup: any = { id: 'straight-arm-unresolved-warmup', sessionId: session.id, trackId: straightArm.id, setType: 'warmup', weight: 30, reps: 12, createdAt: asOf - 3_700_000, completedAt: asOf - 3_600_000, trainingIntent: { contractVersion: '1.0.0', occurrenceId: 'missing-occurrence' } };
    sets.push(unresolvedWarmup);
    addSet('legacy-warmup', legacy, 'warmup');
    const input = { session, sets, tracks, exercises, sessionItems, asOf };
    const before = JSON.stringify(input);
    const first = reconcileTrainingEvidenceForSession(input as any);
    const second = reconcileTrainingEvidenceForSession(input as any);
    return { first, deterministic: JSON.stringify(first) === JSON.stringify(second), unchanged: JSON.stringify(input) === before };
  }, AS_OF);

  expect(report.first.counts).toMatchObject({ persistedSets: 26, warmups: 2, workingSets: 24, otherSetClassifications: 0, trainingExposureQualifyingSets: 24, structuredEvidenceRows: 20, comparableStrengthQualifyingSets: 24, unresolvedOrAmbiguousEvidence: 1 });
  expect(report.first.rows.filter(row => row.setType === 'working' && row.eligibility.structuredEvidence === 'eligible')).toHaveLength(19);
  expect(report.first.rows.filter(row => row.setType === 'working' && row.intent.source !== 'structured')).toHaveLength(5);
  expect(report.first.rows.find(row => row.setId === 'straight-arm-unresolved-warmup')).toMatchObject({ setType: 'warmup', intent: { source: 'invalid_structured' }, occurrence: { state: 'invalid' }, eligibility: { trainingExposure: 'excluded' } });
  expect(report.first.rows.filter(row => row.setId === 'left-side-set' || row.setId === 'right-side-set').map(row => [row.exerciseId, row.side])).toEqual([['left-lateral', 'left'], ['right-lateral', 'right']]);
  expect(report.first.rows.find(row => row.setId === 'lat-1')?.eligibility).toMatchObject({ strengthSignal: 'eligible', comparableStrength: 'eligible', personalRecord: 'eligible', finalDailyExport: 'eligible' });
  expect(report.deterministic).toBe(true);
  expect(report.unchanged).toBe(true);
});

test('timestamp output distinguishes session fallback from source-unknown set timestamps', async ({ page }) => {
  await page.route('**/__ifb043_reconciliation', route => route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1">reconciliation fixture' }));
  await page.goto('/__ifb043_reconciliation');
  const timestamps = await page.evaluate(async asOf => {
    const { reconcileTrainingEvidenceForSession } = await import('/src/domain/training/trainingEvidenceReconciliation.ts');
    const session: any = { id: 'timestamp-session', startedAt: asOf - 1000, endedAt: asOf - 500 };
    const exercise: any = { id: 'e', name: 'Timestamp Exercise', normalizedName: 'timestamp exercise', equipmentTags: [], metricMode: 'reps', createdAt: 1 };
    const track: any = { id: 't', exerciseId: 'e', displayName: 'Timestamp Exercise', trackType: 'strength', trackingMode: 'weightedReps' };
    const set: any = { id: 's', sessionId: session.id, trackId: track.id, setType: 'working', weight: 20, reps: 8, createdAt: asOf - 1000 };
    return reconcileTrainingEvidenceForSession({ session, sets: [set], tracks: [track], exercises: [exercise], sessionItems: [], asOf }).rows[0].timestamp;
  }, AS_OF);
  expect(timestamps).toMatchObject({ consumerEffectiveAt: AS_OF - 500, effectiveTimeBasis: 'session_endedAt_fallback', provenance: 'inherited_from_session' });
});

test('ambiguous planned exercise links and out-of-window evidence stay explicit', async ({ page }) => {
  await page.route('**/__ifb043_reconciliation', route => route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1">reconciliation fixture' }));
  await page.goto('/__ifb043_reconciliation');
  const report = await page.evaluate(async asOf => {
    const { reconcileTrainingEvidenceForSession } = await import('/src/domain/training/trainingEvidenceReconciliation.ts');
    const session: any = { id: 'old-session', startedAt: asOf - 200 * 86_400_000, endedAt: asOf - 200 * 86_400_000 };
    const exercise: any = { id: 'e', name: 'Legacy Row', normalizedName: 'legacy row', equipmentTags: [], metricMode: 'reps', createdAt: 1 };
    const track: any = { id: 't', exerciseId: 'e', displayName: 'Legacy Row', trackType: 'strength', trackingMode: 'weightedReps' };
    const items: any[] = [
      { id: 'item-a', sessionId: session.id, trackId: track.id, orderIndex: 0, plannedExerciseOccurrenceId: 'exercise-occurrence-a', createdAt: 1 },
      { id: 'item-b', sessionId: session.id, trackId: track.id, orderIndex: 1, plannedExerciseOccurrenceId: 'exercise-occurrence-b', createdAt: 2 },
    ];
    const sets: any[] = [
      { id: 'ambiguous-working', sessionId: session.id, trackId: track.id, setType: 'working', weight: 40, reps: 8, createdAt: 1, completedAt: session.endedAt },
      { id: 'other-classification', sessionId: session.id, trackId: track.id, setType: 'other', weight: 40, reps: 8, createdAt: 2, completedAt: session.endedAt },
    ];
    return reconcileTrainingEvidenceForSession({ session, sets, tracks: [track], exercises: [exercise], sessionItems: items, asOf });
  }, AS_OF);
  expect(report.counts).toMatchObject({ persistedSets: 2, workingSets: 1, otherSetClassifications: 1, structuredEvidenceRows: 0, unresolvedOrAmbiguousEvidence: 2 });
  expect(report.rows[0]).toMatchObject({ occurrence: { state: 'ambiguous' }, eligibility: { finalDailyExport: 'excluded' }, reasons: { finalDailyExport: ['outside_daily_export_reporting_windows_or_scope'] } });
});
