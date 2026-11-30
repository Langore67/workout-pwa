/** Browser-only audit. Instrumented baseline source is generated from the
 * committed D.1 Git object; none of these observations supplies production truth. */
import * as current from '/src/strength/Strength.ts';
import * as baseline from '/coverage/i7d2-baseline/Strength.ts';
import * as oldContributors from '/coverage/i7d2-baseline/strengthContributors.ts';
import { buildStrengthPatternContributors } from '/src/strength/strengthContributors.ts';
import { resolvePerformedSetIntent } from '/src/domain/sets/performedSetIntent.ts';

export async function auditFrozenStrengthSignal(input: any) {
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const traces: any[] = [];
  baseline.STRENGTH_AUDIT.length = 0;
  const trend = await current.computeStrengthTrend(52, 28, { onEvidence: e => traces.push(e) });
  const oldTrend = await baseline.computeStrengthTrend(52, 28);
  const currentResult = await current.computeStrengthIndexAt(input.asOf, 28, { onEvidence: e => traces.push(e) });
  const oldCurrent = await baseline.computeStrengthIndexAt(input.asOf, 28);
  const prior = await current.computeStrengthIndexAt(input.asOf - 14 * 86400000, 28, { onEvidence: e => traces.push(e) });
  const oldPrior = await baseline.computeStrengthIndexAt(input.asOf - 14 * 86400000, 28);
  const earliest = Math.min(...input.sets.map((s: any) => Number(s.completedAt ?? s.createdAt)).filter((t: number) => Number.isFinite(t) && t > 0));
  const historyDays = Math.ceil((input.asOf - earliest) / 86400000) + 1;
  await current.computeStrengthIndexAt(input.asOf, historyDays, { onEvidence: e => traces.push(e) });
  await baseline.computeStrengthIndexAt(input.asOf, historyDays);
  const exact = {
    trend: equal(trend, oldTrend), current: equal(currentResult, oldCurrent), prior: equal(prior, oldPrior),
    calculationInputs: equal(traces, baseline.STRENGTH_AUDIT),
  };
  if (Object.values(exact).some(v => !v)) throw new Error('Frozen actual Strength Signal calculation or input trace differs from committed D.1.');
  const setsById = new Map(input.sets.map((s: any) => [s.id, s]));
  const tracksById = new Map(input.tracks.map((t: any) => [t.id, t]));
  const auditDisplay = (trace: any) => {
    oldContributors.CONTRIBUTOR_AUDIT.length = 0;
    const oldDisplay = oldContributors.buildStrengthPatternContributors(input, trace.bodyweight, { nowMs: trace.snapshotAt });
    const oldRows = [...oldContributors.CONTRIBUTOR_AUDIT];
    const displayIds: string[] = [];
    const display = buildStrengthPatternContributors(input, trace.bodyweight, { nowMs: trace.snapshotAt, onIncludedSet: id => displayIds.push(id) });
    if (!equal(display, oldDisplay) || !equal(displayIds, oldRows.map((r: any) => r.setId))) throw new Error('Historical contributor display changed.');
    const actualIds = new Set(trace.observations.map((o: any) => o.setId));
    const visibleIds = new Set(displayIds);
    const displayOnly = oldRows.filter((r: any) => !actualIds.has(r.setId));
    const scoringOnly = trace.observations.filter((r: any) => !visibleIds.has(r.setId));
    const exerciseIds = new Set([...oldRows, ...trace.observations].map((r: any) => r.exerciseId));
    const discrepancies: any[] = [];
    for (const exerciseId of exerciseIds) {
      const scoredRows = trace.observations.filter((r: any) => r.exerciseId === exerciseId);
      const displayedRows = oldRows.filter((r: any) => r.exerciseId === exerciseId);
      const extra = displayOnly.filter((r: any) => r.exerciseId === exerciseId);
      const missing = scoringOnly.filter((r: any) => r.exerciseId === exerciseId);
      const pattern = scoredRows[0]?.pattern ?? displayedRows[0]?.movement;
      const actual = current.scoreStrengthSignalObservations(pattern, scoredRows, trace.bodyweight);
      const displayTop = Math.max(0, ...displayedRows.map((r: any) => r.scoredE1RM));
      const best3 = displayedRows.map((r: any) => r.workingValue).sort((a: number, b: number) => b - a).slice(0, 3);
      const displayWorking = best3.length ? best3.reduce((a: number, b: number) => a + b, 0) / best3.length : 0;
      const displayExposure = Math.min(1, displayedRows.length / 6);
      const displayedScore = Math.round((displayTop * .55 + displayWorking * .30 + displayTop * displayExposure * .15) / Math.pow(trace.bodyweight, .67) * 100) / 100;
      const alignedScore = Math.round(actual.normalized * 100) / 100;
      if (!extra.length && !missing.length && displayedScore === alignedScore) continue;
      discrepancies.push({ exerciseId, name: input.exercises.find((e: any) => e.id === exerciseId)?.name ?? displayedRows[0]?.label,
        pattern, actualSetCount: scoredRows.length, displayedSetCount: displayedRows.length,
        displayOnly: extra.map((r: any) => { const set: any = setsById.get(r.setId); const track: any = tracksById.get(set.trackId); return { setId: r.setId, intent: resolvePerformedSetIntent(set, track), setType: set.setType, trackType: track?.trackType,
          setAt: Number(set.completedAt ?? set.createdAt), sessionEndedAt: input.sessions.find((s: any) => s.id === set.sessionId)?.endedAt,
          outsideSetWindow: Number(set.completedAt ?? set.createdAt) < trace.windowStartAt || Number(set.completedAt ?? set.createdAt) > trace.snapshotAt }; }),
        scoringOnlySetIds: missing.map((r: any) => r.setId), populationMismatch: !!(extra.length || missing.length),
        actualComponents: { top: actual.topSet, working: actual.working, hardSets: actual.hardSets, completed: actual.completedWorkingSets, exposure: actual.exposure },
        displayedComponents: { top: displayTop, working: displayWorking, completed: displayedRows.length, exposure: displayExposure },
        displayedFields: { label: displayedRows[0]?.label, score: displayedScore }, proposedAlignedScore: alignedScore,
        affectedPresentationFields: ['movementBreakdown.includedExercises', 'movementBreakdown.includedExercises.score', ...(!!scoredRows.length !== !!displayedRows.length ? ['composites.exerciseCount', 'debugComposites.exerciseCount'] : [])],
      });
    }
    return { snapshotAt: trace.snapshotAt, windowDays: trace.windowDays, actualCount: trace.observations.length,
      displayedCount: displayIds.length, displayOnlyCount: displayOnly.length, scoringOnlyCount: scoringOnly.length,
      displayUnchanged: true, display, actualSetIds: [...actualIds], displayedSetIds: displayIds, discrepancies };
  };
  const displays = traces.slice(0, 54).map(auditDisplay);
  const historicalTechniqueIds = new Set(input.sets.filter((s: any) => resolvePerformedSetIntent(s, tracksById.get(s.trackId) as any) === 'technique').map((s: any) => s.id));
  const displayedTechniqueIds = new Set(displays.flatMap(d => d.discrepancies.flatMap(x => x.displayOnly.filter((s: any) => s.intent === 'technique').map((s: any) => s.setId))));
  return { exact, trend, current: currentResult, prior, traces,
    baselineTraces: baseline.STRENGTH_AUDIT,
    contributors: { current: displays[52], prior: displays[53], allHistory: { windowDays: historyDays, actualScoredSetCount: traces[54].observations.length, comparablePublicDisplayExists: false,
      reason: 'Public contributors always use 28 days; an all-history versus current-display difference is not a discrepancy.' },
      historicalTechniqueRecords: historicalTechniqueIds.size,
      historicalTechniqueScored: traces[54].observations.filter((s: any) => historicalTechniqueIds.has(s.setId)).length,
      uniqueTechniqueRowsDisplayedAcrossAudited28dWindows: [...displayedTechniqueIds], weekly: displays.slice(0, 52) },
    preservedHistoricalPresentation: true,
  };
}
