import { expect, test } from "@playwright/test";
import type { Exercise, Session, SetEntry, Track } from "../src/db";
import { buildWeeklyVolume } from "../src/lib/coachExport/weeklyVolume";
import type { CoachExportMetrics } from "../src/lib/coachExport/types";
import { buildCoachReport } from "../src/lib/coachReport/buildCoachReport";
import { formatCoachReportText } from "../src/lib/coachReport/formatCoachReportText";
import { buildCoachStateFromExportMetrics } from "../src/lib/coachState/buildCoachState";

const AS_OF = Date.UTC(2026, 6, 14, 9, 0, 0, 0);

function coverageEntry(overrides: Record<string, any>) {
  return {
    family: "vertical_push",
    label: "Vertical Push",
    status: "missing",
    relationship: "none",
    effectiveSets7d: 0,
    directEffectiveSets7d: 0,
    supportEffectiveSets7d: 0,
    controlExposures7d: 0,
    sessionCount7d: 0,
    contributingExercises: [],
    summary: "No recent vertical-push work.",
    interpretation: "No recent vertical pressing was found.",
    ...overrides,
  };
}

function baseMetrics(overrides: Partial<CoachExportMetrics> = {}): CoachExportMetrics {
  return {
    generatedAt: AS_OF,
    currentPhase: "cut",
    bodyComp: {
      weight: { latest: 190, baseline14d: 192, delta14d: -2 },
      waist: { latest: 36, baseline14d: 36.3, delta14d: -0.3 },
      bodyFatPct: { latest: 20, baseline14d: 20.3, delta14d: -0.3 },
      leanMass: { latest: 150, baseline14d: 150.2, delta14d: -0.2 },
      bodyweightDelta7d: -1,
      bodyweightDelta14d: -2,
    },
    hydration: { latestWaterPct: 57, confidenceLabel: "High", confidenceScore: 82, note: "Stable.", distortionLikely: false },
    strengthSignal: { current: 1.9, delta14d: 0.01, vs90dBestPct: -1, currentBodyweight: 190, bodyweightDaysUsed: 5 },
    phaseQuality: null,
    anchorLifts: [],
    currentMovementFocus: [],
    movementCoverage: {
      asOf: new Date(AS_OF).toISOString(),
      volumeWindowDays: 7,
      recencyWindowDays: 28,
      status: "solid",
      entries: [],
      missingFamilies: [],
      developingFamilies: [],
      coveredFamilies: [],
      summary: "No gaps.",
    },
    exerciseVocabulary: [],
    trainingSignals: { movementQuality: [], stimulusCoverage: [], fatigueReadiness: [], nextWorkoutFocus: [], discussWithGaz: [] },
    coachingMemory: { validatedLearnings: [], activeWatchItems: [], resolvedItems: [], sourceWindow: { sessionCount: 0 } } as any,
    patternSummary: { movementQuality: [], stimulus: [], fatigue: [], constraints: [], progression: [] },
    nextWorkoutFocus: { progressionGuardrails: [], executionPriorities: [], adjustmentTriggers: [] },
    exportConfidence: { score: 80, label: "Strong", components: { waistReadiness: 80, weightDataReady: 80, strengthDataReady: 80, coherenceScore: 80 } },
    weeklyVolume: {
      windowDays: 7,
      groups: [],
      rollups: [],
      balances: [],
      status: "solid",
      summary: "Balanced.",
    },
    readinessNotes: [],
    dataNotes: [],
    ...overrides,
  } as CoachExportMetrics;
}

function buildProgramming(metrics: CoachExportMetrics, overallStatus: "solid" | "watch" | "intervene" | "not_enough_data" = "watch") {
  const coachState = buildCoachStateFromExportMetrics(metrics);
  coachState.snapshot.overallStatus = overallStatus;
  const report = buildCoachReport({ coachState, metrics, generatedAt: AS_OF });
  return { report, text: formatCoachReportText(report) };
}

function balance(overrides: Record<string, any>) {
  return {
    id: "core_carry",
    label: "Core / Carry",
    leftLabel: "Core",
    rightLabel: "Carry",
    leftValue: 8,
    rightValue: 0,
    ratio: null,
    status: "intervene",
    statusLabel: "Core Ahead",
    direction: "left_ahead",
    summary: "Core work is ahead of carry exposure.",
    currentText: "Core: 8 effective sets | Carry: 0 effective sets",
    explanation: "Core work is ahead.",
    action: "Add one carry exposure in the next session.",
    note: "Core work is ahead.",
    ...overrides,
  };
}

function metricsWithBalance(row: Record<string, any>, contributions: NonNullable<NonNullable<CoachExportMetrics["weeklyVolume"]>["latestSession"]>["contributions"] = []) {
  return baseMetrics({
    weeklyVolume: {
      ...baseMetrics().weeklyVolume!,
      status: "watch",
      summary: row.summary ?? "Imbalance remains.",
      balances: [balance(row)],
      latestSession: {
        sessionId: "latest-session",
        completedAt: new Date(AS_OF).toISOString(),
        contributions,
      },
    },
  });
}

// I.1.B intentionally retires coverage-to-priority assertions, not volume/recovery rules.
test("missing vertical push with shoulder sensitivity does not become a movement priority", () => {
  const metrics = baseMetrics({
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      status: "watch",
      entries: [coverageEntry({ context: "This may be intentional while overhead shoulder sensitivity remains active." })],
      missingFamilies: ["Vertical Push"],
      summary: "Vertical Push missing.",
    },
    patternSummary: {
      movementQuality: ["Shoulder sensitivity appears in overhead positions"],
      stimulus: [],
      fatigue: [],
      constraints: ["Shoulder sensitivity linked to behind-head or overhead positions"],
      progression: [],
    },
  });

  const { report } = buildProgramming(metrics);
  const verticalPush = report.programming?.priorities.find((priority) => priority.title === "Vertical Push");

  expect(verticalPush).toBeUndefined();
  expect(report.programming?.priorities).toEqual([]);
});

test("missing carry does not create a programming prescription", () => {
  const metrics = baseMetrics({
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      status: "watch",
      entries: [coverageEntry({ family: "carry", label: "Carry", summary: "No recent carry work.", interpretation: "No recent loaded carry was recorded." })],
      missingFamilies: ["Carry"],
      summary: "Carry missing.",
    },
  });

  const { report } = buildProgramming(metrics);
  const carry = report.programming?.priorities[0];

  expect(carry).toBeUndefined();
  expect(report.coachingActions?.actions).toEqual([]);
});

test("legacy carry imbalance creates no priority even with latest-session carry work", () => {
  const metrics = metricsWithBalance(
    {},
    [{ exerciseName: "farmer carry", bucket: "carry_grip", kind: "prime", count: 2 }]
  );

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("legacy carry imbalance creates no priority without latest-session carry work", () => {
  const metrics = metricsWithBalance({});

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("legacy posterior-chain imbalance creates no completion annotation", () => {
  const metrics = metricsWithBalance(
    {
      id: "quad_posterior_chain",
      label: "Quads / Posterior Chain",
      leftLabel: "Quads",
      rightLabel: "Posterior Chain",
      leftValue: 4,
      rightValue: 14,
      ratio: 0.29,
      statusLabel: "Posterior Chain Ahead",
      direction: "right_ahead",
      summary: "Posterior-chain volume is ahead of quad volume.",
      currentText: "Quads: 4 effective sets | Posterior Chain: 14 effective sets",
      action: "Add one quad-focused exercise or 2-4 quad sets.",
    },
    [{ exerciseName: "back squat", bucket: "quads", kind: "prime", count: 3 }]
  );

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("legacy hip-extension bias is inert with multiple control exposures", () => {
  const metrics = metricsWithBalance(
    {
      id: "glute_max_med_min",
      label: "Glute Max / Med-Min",
      leftLabel: "Glute Max",
      rightLabel: "Glute Med/Min",
      leftValue: 12,
      rightValue: 1,
      ratio: 12,
      statusLabel: "Strong Hip-Extension Bias",
      direction: "left_ahead",
      summary: "Glute max volume is ahead of hip-stability work.",
      currentText: "Glute Max: 12 effective sets | Glute Med/Min: 1 effective sets",
      action: "Add 2-4 hip-stability sets or corrective exposures.",
    },
    [{ exerciseName: "heel tap left/right", bucket: "glute_med_min", kind: "exposure", count: 6 }]
  );

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("legacy hip-extension bias is inert with one exposure", () => {
  const metrics = metricsWithBalance(
    {
      id: "glute_max_med_min",
      label: "Glute Max / Med-Min",
      leftLabel: "Glute Max",
      rightLabel: "Glute Med/Min",
      leftValue: 12,
      rightValue: 1,
      ratio: 12,
      statusLabel: "Strong Hip-Extension Bias",
      direction: "left_ahead",
      summary: "Glute max volume is ahead of hip-stability work.",
      currentText: "Glute Max: 12 effective sets | Glute Med/Min: 1 effective sets",
      action: "Add 2-4 hip-stability sets or corrective exposures.",
    },
    [{ exerciseName: "heel tap", bucket: "glute_med_min", kind: "exposure", count: 1 }]
  );

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("legacy biceps/triceps balance creates no priority or completion annotation", () => {
  const metrics = metricsWithBalance(
    {
      id: "arms",
      label: "Arms",
      leftLabel: "Biceps",
      rightLabel: "Triceps",
      leftValue: 10,
      rightValue: 2,
      ratio: 5,
      statusLabel: "Biceps Ahead",
      direction: "left_ahead",
      summary: "Biceps volume is ahead of triceps volume.",
      currentText: "Biceps: 10 effective sets | Triceps: 2 effective sets",
      action: "Add 2-3 direct triceps sets only if direct work is still low.",
    },
    [{ exerciseName: "overhead cable triceps extension", bucket: "triceps_overhead_long_head", kind: "prime", count: 2 }]
  );

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("legacy push/pull balance creates no priority or completion annotation", () => {
  const metrics = metricsWithBalance(
    {
      id: "push_pull",
      label: "Push / Pull",
      leftLabel: "Push",
      rightLabel: "Pull",
      leftValue: 4,
      rightValue: 14,
      ratio: 0.29,
      statusLabel: "Push Behind",
      direction: "right_ahead",
      summary: "Pull volume is ahead of push volume.",
      currentText: "Push: 4 effective sets | Pull: 14 effective sets",
      action: "Add 3-5 pushing sets over the next 7 days, or hold pull volume steady.",
    },
    [{ exerciseName: "bench press", bucket: "chest_pressing", kind: "prime", count: 2 }]
  );

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("warmups remain excluded from retired producer characterization and create no action", () => {
  const sessions: Session[] = [{ id: "latest-session", startedAt: AS_OF - 3600000, endedAt: AS_OF }];
  const tracks: Track[] = [
    { id: "track-carry", exerciseId: "exercise-carry", displayName: "Farmer Carry", trackType: "strength", trackingMode: "weightedReps", warmupSetsDefault: 0, workingSetsDefault: 2, repMin: 1, repMax: 20, restSecondsDefault: 60, weightJumpDefault: 5, createdAt: AS_OF } as any,
  ];
  const exercises: Exercise[] = [{ id: "exercise-carry", name: "Farmer Carry", bodyPart: "Full Body", category: "Strength", createdAt: AS_OF } as any];
  const sets: SetEntry[] = [
    { id: "set-1", sessionId: "latest-session", trackId: "track-carry", setType: "warmup", reps: 20, weight: 50, createdAt: AS_OF - 1000, completedAt: AS_OF - 1000 },
    { id: "set-2", sessionId: "latest-session", trackId: "track-carry", setType: "warmup", reps: 20, weight: 50, createdAt: AS_OF, completedAt: AS_OF },
  ];
  const weeklyVolume = buildWeeklyVolume({ sessions, sets, tracks, exercises, asOf: AS_OF });
  const metrics = baseMetrics({
    weeklyVolume: {
      ...baseMetrics().weeklyVolume!,
      ...weeklyVolume,
      status: "watch",
      balances: [balance({})],
    },
  });

  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(weeklyVolume?.latestSession?.contributions ?? []).toEqual([]);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("recovery and performance pressure still merge while legacy push-behind volume is ignored", () => {
  const metrics = baseMetrics({
    // The existing merge requires comparable decline, not aggregate decline alone.
    comparableStrengthAssessment: { state: "declining" } as any,
    strengthSignal: { current: 1.9, delta14d: -0.04, vs90dBestPct: -4, currentBodyweight: 190, bodyweightDaysUsed: 5 },
    leanPreservation: {
      status: "Watch",
      confidence: "Moderate",
      rawMetrics: { leanMassLatest: 150, leanMassDelta14d: -1 },
      evidence: { positive: [], negative: ["Strength is down."] },
      coachInterpretation: "Muscle preservation needs monitoring.",
    },
    weeklyVolume: {
      ...baseMetrics().weeklyVolume!,
      status: "watch",
      summary: "Push is behind pull.",
      balances: [
        {
          id: "push_pull",
          label: "Push / Pull",
          leftLabel: "Push",
          rightLabel: "Pull",
          leftValue: 8,
          rightValue: 20,
          ratio: 0.4,
          status: "watch",
          statusLabel: "Push Behind",
          direction: "right_ahead",
          summary: "Pull exceeds push.",
          currentText: "Push: 8 effective sets | Pull: 20 effective sets",
          explanation: "Pull volume is ahead.",
          action: "Add 3-5 pushing sets this week.",
          note: "Pull exceeds push.",
        },
      ],
    },
  });

  const { report } = buildProgramming(metrics, "intervene");
  const titles = report.programming?.priorities.map((priority) => priority.title);

  expect(report.programming?.overallStatus).toBe("High Focus");
  expect(titles).toEqual(["Recovery & Performance Preservation"]);
  const merged = report.programming?.priorities.find((priority) => priority.title === "Recovery & Performance Preservation");
  expect(merged?.priority).toBe("high");
  expect(merged?.evidence).toEqual([
    "Coach Snapshot Intervene",
    "Lean Preservation Watch",
    "Comparable strength decline supported",
    "Aggregate Strength Signal -0.04",
  ]);
  expect(report.programming?.priorities.some((priority) => priority.category === "volume")).toBe(false);
});

test("ranking preserves independent recovery and goals after volume removal", () => {
  const metrics = baseMetrics({
    comparableStrengthAssessment: { state: "declining" } as any,
    strengthSignal: { current: 1.9, delta14d: -0.09, vs90dBestPct: -6, currentBodyweight: 190, bodyweightDaysUsed: 5 },
    leanPreservation: {
      status: "Watch",
      confidence: "Moderate",
      rawMetrics: { leanMassLatest: 150, leanMassDelta14d: -1 },
      evidence: { positive: [], negative: ["Lean preservation watch."] },
    },
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      status: "watch",
      entries: [
        coverageEntry({ family: "vertical_push", label: "Vertical Push" }),
        coverageEntry({ family: "carry", label: "Carry" }),
        coverageEntry({ family: "glute_extension", label: "Glute Extension", status: "developing", effectiveSets7d: 2, directEffectiveSets7d: 2, summary: "Developing.", interpretation: "Glute extension is developing." }),
        coverageEntry({ family: "hip_stability", label: "Hip Stability", status: "covered", effectiveSets7d: 2, directEffectiveSets7d: 0, supportEffectiveSets7d: 2, controlExposures7d: 3, summary: "Support only.", interpretation: "Hip stability is supported." }),
      ],
      missingFamilies: ["Vertical Push", "Carry"],
      developingFamilies: ["Glute Extension"],
      summary: "Mixed.",
    },
    weeklyVolume: {
      ...baseMetrics().weeklyVolume!,
      status: "watch",
      balances: [
        {
          id: "push_pull",
          label: "Push / Pull",
          leftLabel: "Push",
          rightLabel: "Pull",
          leftValue: 8,
          rightValue: 20,
          ratio: 0.4,
          status: "watch",
          statusLabel: "Push Behind",
          direction: "right_ahead",
          summary: "Pull exceeds push.",
          currentText: "Push: 8 effective sets | Pull: 20 effective sets",
          explanation: "Pull volume is ahead.",
          action: "Add 3-5 pushing sets this week.",
          note: "Pull exceeds push.",
        },
      ],
    },
    goalProgress: { status: "Watch", read: "Body-fat target still needs progress.", targets: [] },
  });

  const { report } = buildProgramming(metrics, "intervene");

  expect(report.programming?.priorities).toHaveLength(2);
  expect(report.programming?.priorities.map((priority) => priority.title)).toEqual([
    "Recovery & Performance Preservation",
    "Goal Trajectory",
  ]);
  expect(report.programming?.priorities.map((priority) => priority.title)).not.toContain("Glute Extension");
});

test("balanced athlete produces low focus with no action", () => {
  const metrics = baseMetrics({
    cardioSummary: {
      normalizedWalks: [],
      recentWalks: [],
      dailySummaries: [],
      last7d: { walkCount: 2, totalDurationSeconds: 2400, totalDistanceMeters: 3000 } as any,
      last28d: { walkCount: 8, totalDurationSeconds: 9600, totalDistanceMeters: 12000 } as any,
      dataQuality: { unsupportedSignals: [] } as any,
    },
  });

  const { report } = buildProgramming(metrics, "solid");

  expect(report.programming?.overallStatus).toBe("Low Focus");
  expect(report.programming?.priorities).toEqual([
    expect.objectContaining({ title: "Cardio", priority: "low", coachAction: "No action." }),
  ]);
});

test("duplicate and numerous legacy balance candidates cannot reenter priority ranking", () => {
  const rows = ["push_pull", "pressing_scapular", "quad_posterior_chain", "glute_max_med_min", "arms", "core_carry"]
    .map((id, index) => balance({ id, statusLabel: `Bias ${index}`, ratio: 3 }));
  const metrics = baseMetrics({ weeklyVolume: { ...baseMetrics().weeklyVolume!, balances: [...rows, rows[0]] } });
  // I.1.C: legacy credits, ratios and latest-session annotations are inert.
  const { report, text } = buildProgramming(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.weeklyVolume).toBeUndefined();
  expect(text).not.toContain("Rolling 7-Day Volume");
});

test("export never renders a prescription from missing carry compatibility input", () => {
  const metrics = baseMetrics({
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      status: "watch",
      entries: [coverageEntry({ family: "carry", label: "Carry" })],
      missingFamilies: ["Carry"],
      summary: "Carry missing.",
    },
  });

  const { text } = buildProgramming(metrics);
  const programmingIndex = text.indexOf("Programming Intelligence");

  expect(programmingIndex).toBe(-1);
  expect(text).not.toContain("Add one loaded-carry exposure.");
  expect(text).not.toContain("Restore loaded carry exposure.");
  expect(text).not.toContain("Generate workout");
});
