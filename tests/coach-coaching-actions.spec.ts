import { expect, test } from "@playwright/test";
import type { CoachExportMetrics } from "../src/lib/coachExport/types";
import { buildCoachStateFromExportMetrics } from "../src/lib/coachState/buildCoachState";
import { buildCoachReport } from "../src/lib/coachReport/buildCoachReport";
import { formatCoachReportText } from "../src/lib/coachReport/formatCoachReportText";
import { buildCoachDashboardModel } from "../src/lib/coachDashboard/buildCoachDashboardModel";
import { buildTrainingExposureContext } from "../src/domain/training/trainingExposureContext";
import { buildMovementCoverage } from "../src/lib/coachExport/movementCoverage";

const AS_OF = Date.UTC(2026, 6, 14, 9, 0, 0, 0);

function entry(overrides: Record<string, any>) {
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
    summary: "Missing.",
    interpretation: "No recent movement was found.",
    ...overrides,
  };
}

function baseMetrics(overrides: Partial<CoachExportMetrics> = {}): CoachExportMetrics {
  return {
    generatedAt: AS_OF,
    currentPhase: "cut",
    bodyComp: {
      weight: { latest: 190, baseline14d: 193, delta14d: -3 },
      waist: { latest: 36, baseline14d: 36.5, delta14d: -0.5 },
      bodyFatPct: { latest: 20, baseline14d: 20.5, delta14d: -0.5 },
      leanMass: { latest: 150, baseline14d: 151, delta14d: -1 },
      bodyweightDelta7d: -1.5,
      bodyweightDelta14d: -3,
    },
    hydration: { latestWaterPct: 57, confidenceLabel: "High", confidenceScore: 82, note: "Stable.", distortionLikely: false },
    strengthSignal: { current: 1.9, delta14d: -0.04, vs90dBestPct: -3, currentBodyweight: 190, bodyweightDaysUsed: 5 },
    phaseQuality: null,
    anchorLifts: [],
    currentMovementFocus: [],
    movementCoverage: {
      asOf: new Date(AS_OF).toISOString(),
      volumeWindowDays: 7,
      recencyWindowDays: 28,
      status: "watch",
      entries: [],
      missingFamilies: [],
      developingFamilies: [],
      coveredFamilies: [],
      summary: "Mixed.",
    },
    exerciseVocabulary: [],
    trainingSignals: { movementQuality: [], stimulusCoverage: [], fatigueReadiness: [], nextWorkoutFocus: [], discussWithGaz: [] },
    coachingMemory: { validatedLearnings: [], activeWatchItems: [], resolvedItems: [], sourceWindow: { sessionCount: 0 } } as any,
    patternSummary: { movementQuality: [], stimulus: [], fatigue: [], constraints: [], progression: [] },
    nextWorkoutFocus: { progressionGuardrails: [], executionPriorities: [], adjustmentTriggers: [] },
    exportConfidence: { score: 80, label: "Strong", components: { waistReadiness: 80, weightDataReady: 80, strengthDataReady: 80, coherenceScore: 80 } },
    weeklyVolume: { windowDays: 7, groups: [], rollups: [], balances: [], status: "solid", summary: "Balanced." },
    readinessNotes: [],
    dataNotes: [],
    ...overrides,
  } as CoachExportMetrics;
}

function reportFor(metrics: CoachExportMetrics, overallStatus: "solid" | "watch" | "intervene" | "not_enough_data" = "watch") {
  const coachState = buildCoachStateFromExportMetrics(metrics);
  coachState.snapshot.overallStatus = overallStatus;
  const report = buildCoachReport({ coachState, metrics, generatedAt: AS_OF });
  return { report, text: formatCoachReportText(report) };
}

function section(text: string, start: string, end: string) {
  const startIndex = text.indexOf(start);
  const endIndex = text.indexOf(end, startIndex + start.length);
  return text.slice(startIndex, endIndex > startIndex ? endIndex : undefined);
}

// I.1.B: coverage labels are not programming targets; independent actions remain.
test("missing vertical push does not prescribe pressing even with shoulder context", () => {
  const metrics = baseMetrics({
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      entries: [entry({ family: "vertical_push", label: "Vertical Push", context: "This may be intentional while overhead shoulder sensitivity remains active." })],
      missingFamilies: ["Vertical Push"],
    },
    patternSummary: {
      movementQuality: ["Shoulder sensitivity appears in overhead positions"],
      stimulus: [],
      fatigue: [],
      constraints: ["Shoulder sensitivity linked to overhead positions"],
      progression: [],
    },
  });

  const { report } = reportFor(metrics);
  expect(report.programming?.priorities).toEqual([]);
  expect(report.coachingActions?.actions).toEqual([]);
});

test("independent recovery action remains without a missing-carry prescription", () => {
  const metrics = baseMetrics({
    comparableStrengthAssessment: { state: "declining" } as any,
    leanPreservation: {
      status: "Watch",
      confidence: "Moderate",
      rawMetrics: { leanMassLatest: 150, leanMassDelta14d: -1 },
      evidence: { positive: [], negative: ["Strength is down."] },
    },
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      entries: [entry({ family: "carry", label: "Carry" })],
      missingFamilies: ["Carry"],
    },
  });

  const { report, text } = reportFor(metrics, "intervene");
  const actions = report.coachingActions?.actions ?? [];

  expect(actions.map((action) => action.title)).toEqual(["Recovery & Performance Preservation"]);
  expect(actions[0]).toEqual(expect.objectContaining({
    objective: "Protect lean mass.",
    expectedBenefit: "Improve recovery and preserve strength.",
    confidence: "High",
  }));
  expect(text).not.toContain("Coaching Actions");
});

test("trap-compensation context does not turn missing carry exposure into a target", () => {
  const metrics = baseMetrics({
    strengthSignal: { current: 1.9, delta14d: 0.01, vs90dBestPct: -1, currentBodyweight: 190, bodyweightDaysUsed: 5 },
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      entries: [entry({ family: "carry", label: "Carry" })],
      missingFamilies: ["Carry"],
    },
    patternSummary: {
      movementQuality: ["Trap compensation shows up under fatigue."],
      stimulus: [],
      fatigue: [],
      constraints: ["Trap compensation remains active."],
      progression: [],
    },
  });

  const { report } = reportFor(metrics);
  const carry = report.coachingActions?.actions.find((action) => action.title === "Carry");

  expect(carry).toBeUndefined();
  expect(report.coachingActions?.actions).toEqual([]);
});

test("deferred weekly-volume action remains but covered hip stability creates no action", () => {
  const metrics = baseMetrics({
    strengthSignal: { current: 1.9, delta14d: 0.01, vs90dBestPct: -1, currentBodyweight: 190, bodyweightDaysUsed: 5 },
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      entries: [
        entry({ family: "hip_stability", label: "Hip Stability", status: "covered", directEffectiveSets7d: 0, effectiveSets7d: 2, supportEffectiveSets7d: 2, controlExposures7d: 3 }),
      ],
    },
    weeklyVolume: {
      ...baseMetrics().weeklyVolume!,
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

  const { report } = reportFor(metrics);
  const actions = report.coachingActions?.actions ?? [];

  expect(actions.map((action) => action.title)).toEqual(["Push Volume"]);
  expect(actions[0]).toEqual(expect.objectContaining({
    objective: "Restore push/pull balance.",
    expectedBenefit: "Reduce weekly imbalance.",
    confidence: "Medium",
  }));
  expect(actions[0].objective).not.toMatch(/\d|sets|reps/i);
  expect(actions[0].constraints).toEqual([]);
});

test("actions preserve programming order and remove duplicate transformed titles", () => {
  const metrics = baseMetrics({
    comparableStrengthAssessment: { state: "declining" } as any,
    leanPreservation: {
      status: "Watch",
      confidence: "Moderate",
      rawMetrics: { leanMassLatest: 150, leanMassDelta14d: -1 },
      evidence: { positive: [], negative: ["Strength is down."] },
    },
    movementCoverage: {
      ...baseMetrics().movementCoverage!,
      entries: [
        entry({ family: "vertical_push", label: "Vertical Push" }),
        entry({ family: "hip_stability", label: "Hip Stability", status: "developing", directEffectiveSets7d: 0, effectiveSets7d: 1, supportEffectiveSets7d: 1, controlExposures7d: 1 }),
      ],
      missingFamilies: ["Vertical Push"],
      developingFamilies: ["Hip Stability"],
    },
  });

  const { report } = reportFor(metrics, "intervene");

  const expectedOrder = ["Recovery & Performance Preservation"];
  expect(report.programming?.priorities.map((priority) => priority.title)).toEqual(expectedOrder);
  expect(report.coachingActions?.actions.map((action) => action.title)).toEqual(expectedOrder);
});

for (const status of ["missing", "developing", "covered", "strong"]) {
  test(`all legacy families with ${status} coverage remain evidence, never priorities`, () => {
    const entries = ["horizontal_push", "vertical_push", "horizontal_pull", "vertical_pull", "squat", "hinge", "single_leg", "glute_extension", "hip_stability", "carry", "core"]
      .map(family => entry({ family, label: family, status, effectiveSets7d: status === "missing" ? 0 : 1, supportEffectiveSets7d: 2, controlExposures7d: 3 }));
    const metrics = baseMetrics({ movementCoverage: { ...baseMetrics().movementCoverage!, entries } });
    const before = structuredClone(metrics);
    const { report, text } = reportFor(metrics);
    const dashboard = buildCoachDashboardModel(report);
    expect(report.programming?.priorities).toEqual([]);
    expect(report.coachingActions?.actions).toEqual([]);
    expect(report.exportOnly?.movementCoverage?.rows).toHaveLength(11);
    expect(dashboard.snapshot.programmingPriorities).toEqual([]);
    expect(dashboard.programming.detailPriorities).toEqual([]);
    expect(dashboard.actions?.primaryFocus).toBeUndefined();
    expect(dashboard.programming.emptyState).toBe("No current coaching priorities identified.");
    expect(text).not.toMatch(/Restore direct glute-extension|Add direct .* pattern exposure|Add one loaded-carry/);
    expect(metrics).toEqual(before);
  });
}

for (const reviewed of [true, false]) {
  test(`zero pattern exposure with ${reviewed ? "complete" : "incomplete"} classification does not establish a deficiency`, () => {
    const asOf = AS_OF;
    const input: any = {
      asOf,
      sessions: [{ id: "session", startedAt: asOf - 1000, endedAt: asOf }],
      tracks: [{ id: "track", exerciseId: "exercise", displayName: "Recorded exercise", trackType: "strength" }],
      exercises: [{ id: "exercise", name: "Recorded exercise", ...(reviewed ? { movementTaxonomy: { taxonomyVersion: "1.1.0", disposition: "pattern", pattern: "hinge", exerciseLaterality: "unknown", provenance: "reviewed_catalog_mapping" } } : {}) }],
      sets: [{ id: "set", sessionId: "session", trackId: "track", setType: "working", reps: 8, completedAt: asOf }],
    };
    const trainingExposure = buildTrainingExposureContext(input);
    const movementCoverage = buildMovementCoverage({ ...input, trainingExposure, anchorIntelligence: [] });
    const metrics = baseMetrics({ trainingExposure, movementCoverage });
    const { report } = reportFor(metrics);
    expect(movementCoverage.entries.find(e => e.family === "hip_stability")?.status).toBe("missing");
    expect(trainingExposure.windows.rolling14Days.taxonomy.accounting[reviewed ? "pattern" : "missing"]).toBe(1);
    expect(report.programming?.priorities).toEqual([]);
    expect(report.coachingActions?.actions).toEqual([]);
    expect(report.trainingExposure).toEqual(trainingExposure);
  });
}

test("missing compatibility input and informational no-action priorities use neutral action state", () => {
  const metrics = baseMetrics({ movementCoverage: undefined, weeklyVolume: undefined, cardioSummary: {
    normalizedWalks: [], recentWalks: [], dailySummaries: [],
    last7d: { count: 0, totalDurationSeconds: 0, totalDistanceMeters: 0 },
    last28d: { count: 0, totalDurationSeconds: 0, totalDistanceMeters: 0 },
    dataQuality: { unsupportedSignals: [] },
  } as any });
  const { report } = reportFor(metrics);
  expect(report.programming?.priorities).toEqual([expect.objectContaining({ title: "Cardio", coachAction: "No action." })]);
  expect(report.coachingActions?.actions).toEqual([]);
  expect(report.coachingActions?.summary).toBe("No current coaching priorities identified.");
  expect(buildCoachDashboardModel(report).actions?.primaryFocus).toBeUndefined();
});
