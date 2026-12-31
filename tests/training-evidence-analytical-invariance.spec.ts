import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';

const AS_OF = Date.parse('2026-12-30T18:00:00.000Z');
const VERIFIED_MAIN_COMMIT = 'e403ad8beb640f03eea7626461b981a30490a99e';
const VERIFIED_MAIN_FINGERPRINT = '142d09b8cfa58f4239e687b63fbbfdbbe6a756b11ccc5f57dc8ae6c58206aa81';

test(`synthetic analytical results and daily export match verified main ${VERIFIED_MAIN_COMMIT.slice(0, 7)}`, async ({ page }, info) => {
  await page.route('**/__ifb043_fingerprint', route => route.fulfill({ contentType: 'text/html', body: '<html>synthetic fixture</html>' }));
  await page.goto('/__ifb043_fingerprint');
  const fingerprint = await page.evaluate(async asOf => {
    const { db } = await import('/src/db.ts');
    const { computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { buildStrengthPatternContributors } = await import('/src/strength/strengthContributors.ts');
    const { buildTrainingExposureEventSource } = await import('/src/domain/training/trainingExposureContext.ts');
    const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
    const { buildStructuredTrainingEvidence } = await import('/src/lib/coachExport/structuredTrainingEvidence.ts');
    const { projectDailyTrainingExposure } = await import('/src/lib/coachReport/dailyTrainingExposure.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const { comparableTrainingCandidate } = await import('/src/domain/strength/comparableTrainingContext.ts');
    const { resolvePRCandidate } = await import('/src/domain/sets/personalRecordEligibility.ts');
    const { resolvePerformedSetIntent } = await import('/src/domain/sets/performedSetIntent.ts');
    const { previewPRsForSession } = await import('/src/prs.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    const sessionId = 'ifb043-synthetic-session';
    const structuredExercise: any = { id: 'structured-deadlift', name: 'Synthetic Deadlift', normalizedName: 'synthetic deadlift', metricMode: 'reps', movementPattern: 'hinge', strengthSignalRole: 'included', equipmentTags: [], createdAt: 1 };
    const legacyExercise: any = { id: 'legacy-deadlift', name: 'Synthetic Legacy Deadlift', normalizedName: 'synthetic legacy deadlift', metricMode: 'reps', movementPattern: 'hinge', strengthSignalRole: 'included', equipmentTags: [], createdAt: 1 };
    const structuredTrack: any = { id: 'structured-track', exerciseId: structuredExercise.id, displayName: structuredExercise.name, trackType: 'hypertrophy', trackingMode: 'weightedReps', createdAt: 1 };
    const legacyTrack: any = { id: 'legacy-track', exerciseId: legacyExercise.id, displayName: legacyExercise.name, trackType: 'hypertrophy', trackingMode: 'weightedReps', createdAt: 1 };
    const session: any = { id: sessionId, startedAt: asOf - 7200000, endedAt: asOf - 3600000, templateName: 'Synthetic IF-B043 fingerprint' };
    const exercises = [structuredExercise, legacyExercise];
    const tracks = [structuredTrack, legacyTrack];
    const sessionItems: any[] = [];
    const sets: any[] = [];
    const designation = { objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'unknown' } };
    const add = (id: string, track: any, setType: string, structured: boolean, weight: number) => {
      const at = asOf - 3600000 + sets.length;
      const row: any = { id, sessionId, trackId: track.id, setType, weight, reps: 8, rir: 2, createdAt: at, completedAt: at };
      if (structured) {
        const itemId = `item-${id}`;
        sessionItems.push({ id: itemId, sessionId, trackId: track.id, orderIndex: sessionItems.length, createdAt: at, trainingIntent: { contractVersion: '1.0.0', exerciseId: track.exerciseId, designation } });
        row.sessionItemId = itemId;
        row.trainingIntent = { contractVersion: '1.0.0', occurrenceId: itemId, snapshot: { capturedAt: at, operation: 'completion', context: { exerciseId: track.exerciseId, set: { setType }, track: { trackType: track.trackType }, performedExercise: designation } } };
      }
      sets.push(row);
    };
    for (let i = 0; i < 19; i++) add(`structured-${i + 1}`, structuredTrack, 'working', true, 100 + i);
    for (let i = 0; i < 5; i++) add(`legacy-${i + 1}`, legacyTrack, 'working', false, 80 + i);
    add('structured-warmup', structuredTrack, 'warmup', true, 60);
    add('legacy-warmup', legacyTrack, 'warmup', false, 50);
    await db.transaction('rw', [db.sessions, db.exercises, db.tracks, db.sessionItems, db.sets], async () => {
      await db.sessions.add(session); await db.exercises.bulkAdd(exercises); await db.tracks.bulkAdd(tracks);
      await db.sessionItems.bulkAdd(sessionItems); await db.sets.bulkAdd(sets);
    });
    const input = { sessions: [session], sets, tracks, exercises, sessionItems, asOf };
    const exposureSource = buildTrainingExposureEventSource(input);
    const exposure = buildTrainingExposureEvidence(input);
    const structured = buildStructuredTrainingEvidence(input, exposure, []);
    const dailyExposure = projectDailyTrainingExposure(exposure);
    const dailyExposureText = formatTrainingExposureEvidence(dailyExposure).join('\n');
    let scoringEvidence: any;
    const strength = await computeStrengthIndexAt(asOf, 28, { onEvidence: evidence => { scoringEvidence = evidence; } });
    const anchors = buildStrengthPatternContributors({ sessions: [session], sets, tracks, exercises, sessionItems }, 200, { nowMs: asOf, scoringEvidence });
    const comparable = sets.map(set => {
      const track = tracks.find(row => row.id === set.trackId)!;
      return comparableTrainingCandidate({ set, track, exerciseId: track.exerciseId, exercises, sessionItems }, candidate => resolvePerformedSetIntent(candidate, track) === 'working' && Number.isFinite(candidate.completedAt) && !candidate.deletedAt);
    });
    const prPreview = await previewPRsForSession(sessionId);
    return {
      exposure: { qualifyingCount: exposureSource.events.filter(event => event.kind !== 'control').length, kinds: exposureSource.events.map(event => event.kind).sort() },
      structured: { setIds: structured?.rows.map(row => row.setId).sort() ?? [], rowCount: structured?.rows.length ?? 0 },
      dailyExport: { scope: dailyExposure.scope, windows: Object.keys(dailyExposure.comparisons.windows), exerciseIds: dailyExposure.exercises.map(row => row.canonicalExerciseId ?? row.sourceExerciseId ?? null), formattedText: dailyExposureText },
      strength: { absoluteIndex: strength.absoluteIndex, relativeIndex: strength.relativeIndex, normalizedIndex: strength.normalizedIndex, patterns: strength.patterns, scoredSetIds: scoringEvidence.observations.map((row: any) => row.setId).sort(), anchorContributors: anchors },
      comparable: { eligibleSetIds: sets.filter((_, index) => comparable[index].eligible).map(row => row.id).sort(), identities: comparable.map(row => row.identity) },
      pr: {
        candidateResults: prPreview.candidates.map(({ setId, eligible, reasons, identity }: any) => ({ setId, eligible, reasons, identity })).sort((a: any, b: any) => a.setId.localeCompare(b.setId)),
        comparisons: prPreview.comparisons.slice().sort((a: any, b: any) => `${a.setId}/${a.metric}`.localeCompare(`${b.setId}/${b.metric}`)),
        proposedHits: prPreview.hits,
        proposedRecords: prPreview.proposedRecords.map(({ updatedAt: _updatedAt, ...row }: any) => row).sort((a: any, b: any) => a.trackId.localeCompare(b.trackId)),
      },
    };
  }, AS_OF);
  expect(fingerprint.exposure.qualifyingCount).toBe(24);
  expect(fingerprint.structured.rowCount).toBe(20);
  expect(fingerprint.strength.scoredSetIds).toHaveLength(24);
  expect(fingerprint.comparable.eligibleSetIds).toHaveLength(24);
  const serialized = JSON.stringify(fingerprint);
  const digest = createHash('sha256').update(serialized).digest('hex');
  expect(digest).toBe(VERIFIED_MAIN_FINGERPRINT);
  await info.attach('ifb043-analytical-fingerprint.json', { body: JSON.stringify({ digest, fingerprint }, null, 2), contentType: 'application/json' });
  console.log(`IFB043_MAIN=${VERIFIED_MAIN_COMMIT} IFB043_ANALYTICAL_FINGERPRINT_SHA256=${digest}`);
});
