export async function readMeasurementAnalyticalEvidence(sessionId: string, now: number) {
    const { db } = await import('/src/db.ts');
    const { previewPRsForSession } = await import('/src/prs.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
      const input = { ...await repo.readTrainingIntentRecords(), asOf: now };
      const { buildTrainingExposureEventSource } = await import('/src/domain/training/trainingExposureContext.ts');
      const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
      const { computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
      const { buildExerciseProgressionContext } = await import('/src/domain/progression/exerciseProgressionContext.ts');
      const { computeStrengthSignalV2 } = await import('/src/strength/v2/computeStrengthSignalV2.ts');
      const { buildStrengthGoalProgressContexts } = await import('/src/domain/goals/strengthGoalProgress.ts');
      const { getBestSessionLastNDays } = await import('/src/progression.ts');
      const { resolveCanonicalPerformedTrainingContext } = await import('/src/domain/sets/canonicalPerformedTrainingContext.ts');
      const { resolveStrengthSignalIntentEligibility } = await import('/src/domain/strength/strengthSignalIntentEligibility.ts');
      const tracks = new Map(input.tracks.map(t => [t.id, t]));
      return { events: buildTrainingExposureEventSource(input), exposure: buildTrainingExposureEvidence(input),
        strength: await computeStrengthIndexAt(now), anchors: await computeStrengthSignalV2({ now }),
        goals: buildStrengthGoalProgressContexts({ ...input, goals: input.exercises.map(e => ({ id: 'goal-' + e.id, exerciseId: e.id, active: true, targetMetric: 'load', targetValue: 200 } as any)) }),
        progression: input.exercises.map(e => buildExerciseProgressionContext({ ...input, exerciseId: e.id })),
        gym: await Promise.all(input.tracks.map(async t => [t.id, await getBestSessionLastNDays(t.id, 5)])),
        prEvaluation: await previewPRsForSession(sessionId),
        contexts: input.sets.map(set => ({ id: set.id, context: resolveCanonicalPerformedTrainingContext({ set, track: tracks.get(set.trackId)!, exerciseId: set.trackId, sessionItems: input.sessionItems }),
          strengthIntent: resolveStrengthSignalIntentEligibility({ set, track: tracks.get(set.trackId)!, exercise: input.exercises.find(e => e.id === set.trackId)!, exercises: input.exercises, sessionItems: input.sessionItems }) })) };
}
