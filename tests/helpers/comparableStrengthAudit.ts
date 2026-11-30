import * as progression from '/src/domain/progression/exerciseProgressionContext.ts';
import * as oldProgression from '/coverage/i7d3-baseline/src/domain/progression/exerciseProgressionContext.ts';
import * as anchors from '/src/strength/v2/computeStrengthSignalV2.ts';
import * as oldAnchors from '/coverage/i7d3-baseline/src/strength/v2/computeStrengthSignalV2.ts';
import * as goals from '/src/domain/goals/strengthGoalProgress.ts';
import * as oldGoals from '/coverage/i7d3-baseline/src/domain/goals/strengthGoalProgress.ts';

export async function auditFrozenComparableStrength(input: any) {
  const rows = input.exercises.map((exercise: any) => {
    const args = { ...input, exerciseId: exercise.id };
    const current = progression.buildExerciseProgressionContext(args);
    const baseline = oldProgression.buildExerciseProgressionContext(args);
    const history = progression.buildExerciseProgressionContext({ ...args, lookbackDays: 36500, maxObservations: Number.MAX_SAFE_INTEGER });
    const oldHistory = oldProgression.buildExerciseProgressionContext({ ...args, lookbackDays: 36500, maxObservations: Number.MAX_SAFE_INTEGER });
    const activeGoals = ['load', 'reps'].map(targetMetric => ({ id: `${exercise.id}-${targetMetric}`, exerciseId: exercise.id, active: true, targetMetric, targetValue: targetMetric === 'load' ? 300 : 20 }));
    const goalInput = { ...input, goals: activeGoals };
    const goalEvidence = goals.buildStrengthGoalProgressContexts(goalInput);
    const oldGoalEvidence = oldGoals.buildStrengthGoalProgressContexts(goalInput);
    return { exerciseId: exercise.id, exerciseName: exercise.name, current, history, goalEvidence,
      exact: JSON.stringify(current) === JSON.stringify(baseline) && JSON.stringify(history) === JSON.stringify(oldHistory) && JSON.stringify(goalEvidence) === JSON.stringify(oldGoalEvidence) };
  });
  const currentAnchors = await anchors.computeStrengthSignalV2({ now: input.asOf });
  const baselineAnchors = await oldAnchors.computeStrengthSignalV2({ now: input.asOf });
  const rdl = rows.find((row: any) => row.exerciseName === 'Romanian Deadlift' && row.current?.bestRecentObservation?.e1RM === 189);
  return { baseline: '462eaa3', exact: rows.every((row: any) => row.exact) && JSON.stringify(currentAnchors) === JSON.stringify(baselineAnchors), rows, anchors: currentAnchors, rdl };
}
