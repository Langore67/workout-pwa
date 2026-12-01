import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const directory = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d41-review';
const read = name => JSON.parse(fs.readFileSync(`${directory}/${name}.json`, 'utf8'));
const text = file => { const bytes = fs.readFileSync(file); return bytes.toString(bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replaceAll('\r', ''); };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const reconciliation = {};
const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const before = read(`before-${engine}`), after = read(`after-${engine}`);
  if (!equal(before.oldIds, after.oldIds) || !equal(before.oldDisplay, after.oldDisplay)) throw new Error('Committed baseline reproduction changed.');
  const actualIds = after.ledger.observations.map(row => row.setId).sort();
  if (!equal(actualIds, after.ids.slice().sort()) || new Set(after.ids).size !== actualIds.length) throw new Error('Corrected identity population differs.');
  const extras = after.rows.filter(row => row.previousDisplayIncluded && !row.calculationIncluded);
  const technique = extras.filter(row => row.resolvedPerformedIntent === 'technique');
  const timing = extras.filter(row => row.timestamps.setAt < row.timestamps.windowStartAt || row.timestamps.setAt > row.timestamps.windowEndAt);
  const overlap = technique.filter(row => timing.some(other => row.setId === other.setId));
  if (actualIds.length !== 170 || before.ids.length !== 193 || technique.length !== 12 || timing.length !== 11 || overlap.length) throw new Error('Unexpected frozen decomposition; stop for review.');
  const describe = rows => ({ actualScoringCount: rows.filter(row => row.calculationIncluded).length, previousDisplayedCount: rows.filter(row => row.previousDisplayIncluded).length, correctedDisplayedCount: rows.filter(row => row.displayIncluded).length,
    removedTechniqueSetIds: rows.filter(row => row.previousDisplayIncluded && !row.displayIncluded && row.calculationReason === 'legacy_technique_exclusion').map(row => row.setId),
    removedTimingSetIds: rows.filter(row => row.previousDisplayIncluded && !row.displayIncluded && row.calculationReason === 'outside_set_timestamp_window').map(row => row.setId),
    addedSetIds: rows.filter(row => row.displayIncluded && !row.previousDisplayIncluded).map(row => row.setId),
    otherDiscrepancySetIds: rows.filter(row => row.previousDisplayIncluded !== row.displayIncluded && !['legacy_technique_exclusion', 'outside_set_timestamp_window'].includes(row.calculationReason)).map(row => row.setId) });
  const patterns = ['squat', 'hinge', 'push', 'pull'].map(pattern => ({ pattern, ...describe(after.rows.filter(row => row.pattern === pattern)), scoreUnchanged: true }));
  const keys = [...new Set(after.rows.map(row => JSON.stringify([row.pattern, row.exerciseId])))];
  const exercises = keys.map(key => {
    const [pattern, exerciseId] = JSON.parse(key), rows = after.rows.filter(row => row.pattern === pattern && row.exerciseId === exerciseId), name = rows[0].exerciseName;
    const previous = after.oldDisplay[pattern].find(row => row.label === name), corrected = after.display[pattern].find(row => row.label === name);
    return { exerciseId, name, pattern, ...describe(rows), previousDisplayedExerciseScore: previous?.score ?? null, correctedDisplayedExerciseScore: corrected?.score ?? null, canonicalPatternScoreUnchanged: true };
  });
  reconciliation[engine] = { baselineCommit: '7559174', actualIds, previousDisplayedIds: before.ids, correctedDisplayedIds: after.ids,
    decomposition: { actual: actualIds.length, previous: before.ids.length, corrected: after.ids.length, technique: technique.length, timing: timing.length, overlap: overlap.length, missingActualRowsBefore: after.rows.filter(row => row.calculationIncluded && !row.previousDisplayIncluded).length },
    patterns, exercises, observations: after.rows, previousDisplay: after.oldDisplay, correctedDisplay: after.display };
  const baseline = JSON.parse(fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d3-review/invariance-${engine}.json`, 'utf8'));
  for (const row of extras) {
    const group = baseline.strengthAudit.contributors.current.discrepancies.find(group => group.displayOnly.some(old => old.setId === row.setId));
    const old = group?.displayOnly.find(old => old.setId === row.setId);
    if (!group || group.exerciseId !== row.exerciseId || group.pattern !== row.pattern || old.intent !== row.resolvedPerformedIntent || old.setType !== row.storedSetType || old.setAt !== row.timestamps.setAt || old.sessionEndedAt !== row.timestamps.sessionEndedAt) throw new Error(`Identity reconciliation differs from the accepted D.3 trace: ${row.setId}`);
  }
  const exact = Object.fromEntries(['metrics', 'state', 'report', 'text', 'trend', 'current', 'prior'].map(key => [key, equal(after.protectedEvidence[key], baseline[key])]));
  exact.weeklyScoringInputs = equal(after.protectedEvidence.traces, baseline.strengthAudit.traces.slice(0, 52));
  exact.currentScoringInputs = equal(after.ledger, baseline.strengthAudit.traces[52]);
  exact.priorScoringInputs = equal(after.protectedEvidence.priorLedger, baseline.strengthAudit.traces[53]);
  if (Object.values(exact).some(value => !value)) throw new Error('Protected historical evidence changed.');
  const p = after.protectedEvidence;
  frozen[engine] = { exact, sets: after.historicalSetCount, historicalTechnique: after.techniqueRecords, historicalMetadata: after.newMetadata, recordsUnchanged: after.recordsUnchanged,
    qualifyingCounts: Object.values(p.metrics.trainingExposureEvidence.comparisons.windows).map(window => window.current.observedCounts.qualifyingSets),
    controlExposure: p.metrics.trainingExposure.windows.allHistory.taxonomy.controlExposureCount, currentStrength: p.current.normalizedIndex, priorStrength: p.prior.normalizedIndex,
    delta14d: p.current.normalizedIndex - p.prior.normalizedIndex, weeklyPoints: p.trend.length, exportCharacters: p.text.length, coach: { status: p.report.snapshot.status, confidence: p.report.snapshot.confidence },
    actualCurrentObservations: after.ledger.observations.length, previousDisplayedObservations: before.ids.length, correctedDisplayedObservations: after.ids.length };
}
fs.writeFileSync(`${directory}/reconciliation.json`, JSON.stringify(reconciliation, null, 2));
const reports = {};
for (const name of ['after-audit', 'before-screenshots', 'after-screenshots', 'focused-final', 'component', 'history', 'regression', 'disabled']) {
  if (!fs.existsSync(`${directory}/${name}-tests.json`)) { reports[name] = { pending: true }; continue; }
  const report = read(`${name}-tests`); const failures = [];
  const visit = suite => { for (const spec of suite.specs ?? []) for (const test of spec.tests) if (!['expected', 'skipped'].includes(test.status)) failures.push({ title: spec.title, project: test.projectName, errors: test.results.flatMap(result => result.errors ?? []).map(error => error.message) }); for (const child of suite.suites ?? []) visit(child); };
  for (const suite of report.suites ?? []) visit(suite);
  reports[name] = { ...report.stats, failures };
}
const diagnostics = file => text(file).split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(row => /^src\//.test(row)).map(row => row.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const baselineDiagnostics = diagnostics('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d3-review/i7d3-typescript-final.txt'), currentDiagnostics = diagnostics('coverage/i7d41-typescript.txt');
const typeScript = { baseline: baselineDiagnostics.length, current: currentDiagnostics.length, normalizedMultisetEqual: equal(baselineDiagnostics, currentDiagnostics) };
fs.writeFileSync(`${directory}/typescript-comparison.json`, JSON.stringify({ ...typeScript, baselineDiagnostics, currentDiagnostics }, null, 2));
const protectedSources = ['src/strength/Strength.ts', 'src/domain/strength/strengthSignalIntentEligibility.ts', 'src/domain/training/trainingExposureContext.ts', 'src/domain/progression/exerciseProgressionContext.ts', 'src/strength/strengthComparabilityEvidence.ts', 'src/domain/strength/comparableTrainingContext.ts', 'src/strength/v2/computeStrengthSignalV2.ts', 'src/domain/goals/strengthGoalProgress.ts', 'src/lib/coachExport/cardioStrengthInterferenceContext.ts', 'src/domain/import/ifWorkoutV2.ts', 'src/domain/sets/recordingIntentWorkflow.ts'];
const sourceInvariance = Object.fromEntries(protectedSources.map(file => [file, text(file) === execFileSync('git', ['show', `7559174:${file}`], { encoding: 'utf8' }).replaceAll('\r', '')]));
const changedSourceFiles = execFileSync('git', ['diff', '--name-only', '--', 'src'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const allowedSourceFiles = ['src/components/performance/DashboardChartCard.tsx', 'src/pages/PerformanceDashboardPage.tsx', 'src/strength/strengthContributors.ts'];
if (changedSourceFiles.some(file => !allowedSourceFiles.includes(file)) || Object.values(sourceInvariance).some(value => !value)) throw new Error('A protected or unrelated source file changed.');
execFileSync('git', ['diff', '--check'], { encoding: 'utf8' });
const newFiles = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
for (const file of newFiles) { const result = spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' }); if (![0, 1].includes(result.status) || result.stdout.trim()) throw new Error(`Whitespace failure: ${file}\n${result.stdout}`); }
const backupHash = createHash('sha256').update(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json')).digest('hex').toUpperCase();
const summary = { slice: 'I.7.D.4.1', baselineCommit: '7559174', initialTreeClean: true, branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(), frozenTimestamp: '2026-11-27T13:51:00.000Z', timezone: 'America/New_York', backupSha256: backupHash,
  frozen, reports, typeScript, sourceInvariance, changedSourceFiles, productionBuildPassed: text('coverage/i7d41-build.txt').includes('dist/sw.js'), whitespace: { passed: true, newFiles },
  productionCapabilitiesActivated: false, committed: false, pushed: false, deployed: false,
  authorizedPresentationChanges: ['Canonical contributor identities and counts.', 'Per-exercise contributor scores from admitted observations using the existing formula helper.', 'Associated exercise counts and directly associated explanation wording.'],
  artifacts: directory };
fs.writeFileSync(`${directory}/completion-summary.json`, JSON.stringify(summary, null, 2));
fs.writeFileSync('docs/verification/i7d41-summary.json', JSON.stringify(summary, null, 2) + '\n');
const table = [
  'Movement | Actual scoring | Previous display | Corrected display | Removed technique | Removed timing | Added | Score',
  ...reconciliation.chromium.patterns.map(row => `${row.pattern} | ${row.actualScoringCount} | ${row.previousDisplayedCount} | ${row.correctedDisplayedCount} | ${row.removedTechniqueSetIds.length} | ${row.removedTimingSetIds.length} | ${row.addedSetIds.length} | unchanged`), '',
  'Exercise | Movement | Actual | Previous | Corrected | Technique removed | Timing removed | Previous exercise score | Corrected exercise score | Pattern score',
  ...reconciliation.chromium.exercises.filter(row => row.previousDisplayedCount !== row.correctedDisplayedCount || row.previousDisplayedExerciseScore !== row.correctedDisplayedExerciseScore).map(row => `${row.name} | ${row.pattern} | ${row.actualScoringCount} | ${row.previousDisplayedCount} | ${row.correctedDisplayedCount} | ${row.removedTechniqueSetIds.length} | ${row.removedTimingSetIds.length} | ${row.previousDisplayedExerciseScore ?? 'absent'} | ${row.correctedDisplayedExerciseScore ?? 'absent'} | unchanged`),
].join('\n');
fs.writeFileSync(`${directory}/reconciliation-table.txt`, table + '\n');
console.log(JSON.stringify({ frozen, reports: Object.fromEntries(Object.entries(reports).map(([key, value]) => [key, value.pending ? 'pending' : { passed: value.expected, failed: value.unexpected, skipped: value.skipped }])), typeScript }, null, 2));
