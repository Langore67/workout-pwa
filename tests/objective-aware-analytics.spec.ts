import { expect, test } from "@playwright/test";
import { emptyCanonicalGoalConfiguration, resolveBodyCompositionInterpretation, type CanonicalCoachingContext, type ResolvedAnalyticalCoachingContext } from "../src/profile/coachingContext";
import { buildGoalProgress } from "../src/lib/coachExport/goalEngine";
import { buildCoachIntelligence } from "../src/lib/coachExport/coachIntelligence";
import { buildLeanPreservationComposite } from "../src/lib/coachExport/leanPreservationComposite";
import { evaluateObjectiveAwarePhaseQuality } from "../src/body/phaseQualityModel";
import type { CoachExportMetrics } from "../src/lib/coachExport/types";

function context(strategy: string | undefined, lifecycle: "active" | "unconfigured" | "retired" | "achieved" = strategy ? "active" : "unconfigured"): ResolvedAnalyticalCoachingContext {
  const configuration = emptyCanonicalGoalConfiguration();
  configuration.primaryObjective = { lifecycle: "active", value: "Maximal Strength" };
  configuration.bodyCompositionStrategy = strategy ? { lifecycle, value: strategy } : { lifecycle: "unconfigured" };
  configuration.individualGoals.targetWeightLb = { lifecycle: "retired", value: 167 };
  return {
    configuration,
    configurationSource: "canonical",
    legacyEvidence: { sources: ["synthetic legacy fixture"], individualGoals: { targetWeightLb: 167 } },
    activeMesocycleObjective: { lifecycle: "active", value: "Muscle Acquisition", provenance: { mesocycleId: "synthetic-m1", name: "Synthetic M1", startDate: "2026-12-01", endDate: "2027-02-01" } },
    missingEvidence: [],
    bodyCompositionInterpretation: strategy ? resolveBodyCompositionInterpretation({
      configuration, configurationSource: "canonical", legacyEvidence: { sources: [], individualGoals: {} }, activeMesocycleObjective: { lifecycle: "active", value: "Muscle Acquisition" }, missingEvidence: [],
    }).value : "unknown",
    ...(!strategy ? { bodyCompositionInterpretationReason: "Synthetic strategy is unconfigured." } : {}),
  };
}

function metrics(strategy: string | undefined, overrides: Partial<CoachExportMetrics> = {}): CoachExportMetrics {
  const now = Date.now();
  return {
    generatedAt: now,
    currentPhase: "cut",
    coachingContext: context(strategy),
    bodyEvidenceFreshness: { weight: true, waist: true, bodyFatPct: true, leanMass: true },
    bodyTrendInputs: {
      method: "rolling_5_data_points_except_waist",
      weight7d: { rawLatest: 180, rolling5: 180, baseline14d: 181, delta14d: -1, sampleCount: 4, latestAt: now, baselineSampleCount: 3 },
      weight14d: { rawLatest: 180, rolling5: 180, baseline14d: 181, delta14d: -1, sampleCount: 4, latestAt: now, baselineSampleCount: 3 },
      bodyFatPct: { rawLatest: 20, rolling5: 20, baseline14d: 20, delta14d: 0, sampleCount: 4, latestAt: now, baselineSampleCount: 3 },
      visceralFat: { rawLatest: 8, rolling5: 8, baseline14d: 8, delta14d: 0, sampleCount: 4, latestAt: now, baselineSampleCount: 3 },
      leanMass: { rawLatest: 140, rolling5: 140, baseline14d: 140, delta14d: 0, sampleCount: 4, latestAt: now, baselineSampleCount: 3 },
      fatMass: { rawLatest: 40, rolling5: 40, baseline14d: 40, delta14d: 0, sampleCount: 4, latestAt: now, baselineSampleCount: 3 },
      waist: { rawLatest: 36, baseline14d: 36, delta14d: 0, sampleCount: 4, latestAt: now, baselineSampleCount: 3 },
    },
    bodyComp: {
      weight: { latest: 180, baseline14d: 181, delta14d: -1 },
      waist: { latest: 36, baseline14d: 36, delta14d: 0 },
      bodyFatPct: { latest: 20, baseline14d: 20, delta14d: 0 },
      leanMass: { latest: 140, baseline14d: 140, delta14d: 0 },
      visceralFat: { latest: 8, baseline14d: 8, delta14d: 0 },
      bodyweightDelta7d: -0.5,
      bodyweightDelta14d: -1,
    },
    hydration: { latestWaterPct: 55, confidenceLabel: "High", confidenceScore: 90, note: "Synthetic high confidence" },
    strengthSignal: { current: 1.2, delta14d: 0, vs90dBestPct: 0, currentBodyweight: 180, bodyweightDaysUsed: 4 },
    phaseQuality: null,
    anchorLifts: [],
    exerciseVocabulary: [],
    trainingSignals: { movementQuality: [], stimulusCoverage: [], fatigueReadiness: [], nextWorkoutFocus: [], discussWithGaz: [] },
    patternSummary: { movementQuality: [], stimulus: [], fatigue: [], constraints: [], progression: [] },
    nextWorkoutFocus: { progressionGuardrails: [], executionPriorities: [], adjustmentTriggers: [] },
    exportConfidence: { score: 0, label: "Low", components: { waistReadiness: 0, weightDataReady: 0, strengthDataReady: 0, coherenceScore: 0 } },
    readinessNotes: [], dataNotes: [],
    ...overrides,
  } as CoachExportMetrics;
}

test("fat-loss strategy retains applicable active-goal and trend behavior", () => {
  const ctx = context("Fat Loss");
  ctx.configuration.individualGoals.targetWeightLb = { lifecycle: "active", value: 175 };
  const result = buildGoalProgress({ context: ctx, goals: { targetWeightLb: 167 }, evidenceFreshness: { weight: true, waist: true, bodyFatPct: true, leanMass: true }, bodyComp: metrics("Fat Loss").bodyComp });
  expect(result.status).toBe("On Track");
  expect(result.rows).toMatchObject([{ label: "Weight", target: 175, status: "On Track" }]);
  expect(result.rows.some((row) => row.label === "Waist-to-Height Ratio")).toBe(false);
  expect(buildCoachIntelligence(metrics("Fat Loss")).fatLossStatus).toBe("Watch");
});

test("maintenance and muscle acquisition do not receive an unconditional fat-loss penalty", () => {
  for (const strategy of ["Maintenance", "Muscle Acquisition"]) {
    const intelligence = buildCoachIntelligence(metrics(strategy, { bodyComp: {
      weight: { latest: 184, baseline14d: 180, delta14d: 4 }, waist: { latest: 37, baseline14d: 36, delta14d: 1 },
      bodyFatPct: { latest: 22, baseline14d: 20, delta14d: 2 }, leanMass: { latest: 140, baseline14d: 140, delta14d: 0 },
      bodyweightDelta7d: 2, bodyweightDelta14d: 4,
    } }));
    expect(intelligence.fatLossStatus).toBe("Not Applicable");
    expect(intelligence.overallStatus).not.toBe("Intervene");
  }
  for (const strategy of ["Maintenance", "Muscle Acquisition"]) {
    const noLeanEvidence = metrics(strategy, {
      leanPreservation: null,
      bodyEvidenceFreshness: { weight: false, waist: false, bodyFatPct: false, leanMass: false },
    });
    expect(buildCoachIntelligence(noLeanEvidence).overallStatus).toBe("Insufficient Data");
  }
  const maintenance = metrics("Maintenance", {
    comparableStrengthAssessment: { state: "maintained" } as any,
    leanPreservation: { status: "Strong", confidence: "High", rawMetrics: { leanMassLatest: 140, leanMassDelta14d: 0 }, evidence: { positive: [], negative: [] } },
  });
  expect(buildCoachIntelligence(maintenance).fatLossStatus).toBe("Not Applicable");
  expect(buildCoachIntelligence(maintenance).overallStatus).toBe("On Track");
});

test("strength and mesocycle objectives remain separate from body strategy", () => {
  const ctx = context("Maintenance");
  ctx.configuration.primaryObjective = { lifecycle: "active", value: "Maximal Strength" };
  ctx.activeMesocycleObjective.value = "Muscle Acquisition";
  const intelligence = buildCoachIntelligence(metrics("Maintenance", { coachingContext: ctx }));
  expect(intelligence.fatLossStatus).toBe("Not Applicable");
  expect(ctx.configuration.primaryObjective.value).toBe("Maximal Strength");
  expect(ctx.activeMesocycleObjective.value).toBe("Muscle Acquisition");
  expect(ctx.bodyCompositionInterpretation).toBe("maintenance");
});

test("retired, achieved and unconfigured targets cannot resurrect the legacy 167 lb target", () => {
  for (const lifecycle of ["retired", "achieved", "unconfigured"] as const) {
    const ctx = context("Fat Loss");
    ctx.configuration.individualGoals.targetWeightLb = lifecycle === "unconfigured" ? { lifecycle } : { lifecycle, value: 167 };
    const result = buildGoalProgress({ context: ctx, goals: { targetWeightLb: 167 }, evidenceFreshness: { weight: true, waist: true, bodyFatPct: true, leanMass: true }, bodyComp: metrics("Fat Loss").bodyComp });
    expect(result.rows.find((row) => row.label === "Weight")).toBeUndefined();
    expect(result.goalStates?.find((state) => state.key === "targetWeightLb")?.assessment).toBe("inactive");
  }
});

test("missing, stale, invalid and unknown body strategy context reports uncertainty", () => {
  const missing = context(undefined);
  const goal = buildGoalProgress({ context: missing, goals: { targetWeightLb: 167 }, bodyComp: metrics(undefined).bodyComp });
  expect(goal.status).toBe("Not Available");
  const legacyOnly = { ...missing, configurationSource: "missing" as const };
  expect(buildGoalProgress({ context: legacyOnly, goals: { targetWeightLb: 167 }, bodyComp: metrics(undefined).bodyComp }).status).toBe("Insufficient Evidence");
  const stale = metrics("Fat Loss", { bodyEvidenceFreshness: { weight: false, waist: false, bodyFatPct: false, leanMass: false } });
  expect(buildCoachIntelligence(stale).fatLossStatus).toBe("Insufficient Data");
  const invalid = { ...context(undefined), configurationSource: "invalid" as const, bodyCompositionInterpretationReason: "invalid synthetic configuration" };
  expect(buildCoachIntelligence(metrics(undefined, { coachingContext: invalid })).fatLossStatus).toBe("Insufficient Data");
  const unknown = { ...context("Recomposition"), bodyCompositionInterpretation: "unknown" as const, bodyCompositionInterpretationReason: "unknown synthetic strategy" };
  expect(buildCoachIntelligence(metrics("Recomposition", { coachingContext: unknown })).fatLossStatus).toBe("Insufficient Data");
});

test("Phase Quality uses canonical strategy and refuses missing or stale context", () => {
  const input = { weightDelta: -1, waistDelta: -0.4, correctedLeanDelta: 0, correctedBodyFatDelta: -0.4, sampleCount: 5 };
  expect(evaluateObjectiveAwarePhaseQuality(context("Fat Loss"), input, { weightFresh: true, waistFresh: true }).title).toBe("CUT QUALITY");
  expect(evaluateObjectiveAwarePhaseQuality(context("Maintenance"), input, { weightFresh: true, waistFresh: true }).title).toBe("MAINTENANCE QUALITY");
  expect(evaluateObjectiveAwarePhaseQuality(context("Muscle Acquisition"), input, { weightFresh: true, waistFresh: true }).title).toBe("BULK QUALITY");
  expect(evaluateObjectiveAwarePhaseQuality(context(undefined), input, { weightFresh: true, waistFresh: true }).finalStatus).toBe("Insufficient Context");
  expect(evaluateObjectiveAwarePhaseQuality(context("Fat Loss"), input, { weightFresh: false, waistFresh: true }).finalStatus).toBe("Insufficient Context");
});

test("missing lean mass cannot satisfy stable-lean or improvement; comparable decline remains evidence", () => {
  const ctx = context("Maintenance");
  const result = buildLeanPreservationComposite({
    leanMass: { latest: null, baseline14d: null, delta14d: null },
    weight: { latest: 180, baseline14d: 180, delta14d: 0 },
    waist: { latest: 36, baseline14d: 36, delta14d: 0 },
    bodyFatPct: { latest: 20, baseline14d: 20, delta14d: 0 },
    hydration: { latestWaterPct: null, confidenceLabel: "Unknown", confidenceScore: null, note: "missing" },
    strengthSignal: { current: 1, delta14d: 0, vs90dBestPct: 0, currentBodyweight: 180, bodyweightDaysUsed: 0 },
    comparableStrength: { state: "declining" } as any,
    coachingContext: ctx,
    evidenceFreshness: { leanMass: false, weight: true, waist: true, bodyFatPct: true },
  });
  expect(result?.status).toBe("Insufficient Data");
  expect(result?.evidence.negative).toContain("Comparable strength decline supported");
  expect(result?.evidence.positive).not.toContain("Comparable strength maintained");
});

test("comparable strength deterioration remains visible under every strategy", () => {
  for (const strategy of ["Fat Loss", "Maintenance", "Muscle Acquisition", undefined]) {
    const intelligence = buildCoachIntelligence(metrics(strategy, { comparableStrengthAssessment: { state: "declining" } as any }));
    expect(intelligence.performanceTrendStatus).toBe("Regressing");
    expect(intelligence.watchItems.join(" ")).toMatch(/Comparable exercise performance decline is supported/);
  }
});
