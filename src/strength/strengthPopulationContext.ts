import type { StrengthSignalCalculationEvidence } from './Strength';

/** Factual projection of the admitted ledger; no eligibility or score calculation.
 * Cohort IDs are compared only inside their canonical exercise identity. */
export function strengthPopulationContext(evidence: StrengthSignalCalculationEvidence) {
  const groups = new Map<string, { exerciseId: string; knownCohorts: { cohortId: string; setIds: string[] }[]; unknownSetIds: string[] }>();
  for (const row of evidence.observations) {
    let group = groups.get(row.exerciseId);
    if (!group) { group = { exerciseId: row.exerciseId, knownCohorts: [], unknownSetIds: [] }; groups.set(row.exerciseId, group); }
    const standard = row.trainingContext?.resolution.executionStandard;
    if (standard?.kind === 'cohort') {
      let cohort = group.knownCohorts.find(c => c.cohortId === standard.cohortId);
      if (!cohort) { cohort = { cohortId: standard.cohortId, setIds: [] }; group.knownCohorts.push(cohort); }
      cohort.setIds.push(row.setId);
    } else group.unknownSetIds.push(row.setId);
  }
  return {
    exercises: [...groups.values()].sort((a, b) => a.exerciseId.localeCompare(b.exerciseId)).map(group => ({
      ...group, knownCohorts: group.knownCohorts.sort((a, b) => a.cohortId.localeCompare(b.cohortId)).map(c => ({ ...c, setIds: c.setIds.sort() })), unknownSetIds: group.unknownSetIds.sort(),
    })),
    techniqueExcludedSetIds: evidence.excludedStructured.filter(row => row.context?.source === 'structured' && row.context.resolution.objective === 'technique_development').map(row => row.setId).sort(),
    productiveTechniqueExcludedSetIds: evidence.excludedStructured.filter(row => row.context?.source === 'structured' && row.context.resolution.objective === 'technique_development' && row.context.resolution.exposure === 'productive').map(row => row.setId).sort(),
    scoringSetCount: evidence.observations.length,
    latestScoringObservationAt: evidence.observations.length ? Math.max(...evidence.observations.map(row => row.at)) : null,
    limitation: 'Aggregate direction describes the admitted scoring population; it does not establish comparable strength-capability change.',
  };
}

export function strengthPopulationChange(before: ReturnType<typeof strengthPopulationContext>, after: ReturnType<typeof strengthPopulationContext>) {
  const ids = [...new Set([...before.exercises, ...after.exercises].map(row => row.exerciseId))].sort();
  const composition = (context: typeof before, id: string) => {
    const row = context.exercises.find(row => row.exerciseId === id);
    return { cohorts: row?.knownCohorts.map(c => ({ cohortId: c.cohortId, scoringSetCount: c.setIds.length })) ?? [], unknownSetCount: row?.unknownSetIds.length ?? 0 };
  };
  return { scoringSetCountDelta: after.scoringSetCount - before.scoringSetCount,
    exerciseComposition: ids.map(exerciseId => ({ exerciseId, before: composition(before, exerciseId), after: composition(after, exerciseId) }))
      .filter(row => JSON.stringify(row.before) !== JSON.stringify(row.after)),
  };
}
