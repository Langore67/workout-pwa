import type { CoachExportMetrics } from "./types";

export type AssessmentAvailability =
  | "assessable"
  | "partially_assessable"
  | "insufficient_evidence"
  | "unconfigured"
  | "not_applicable"
  | "invalid_context";

export type AssessmentPriority = "primary" | "supporting" | "unresolved" | "not_applicable";

export type CoachAssessmentDomain = {
  id: "strength" | "mesocycle" | "muscle" | "body_composition" | "training_recovery" | "aerobic";
  label: string;
  priority: AssessmentPriority;
  availability: AssessmentAvailability;
  classification: string;
  scope: string;
  freshness?: string;
  confidence?: { label: string; meaning: string };
  observations: string[];
  limitations: string[];
};

export type CoachAssessmentProjection = {
  coverage: {
    status: "complete" | "partial" | "insufficient";
    summary: string;
    assessableDomains: string[];
    limitedDomains: string[];
    notApplicableDomains: string[];
  };
  domains: CoachAssessmentDomain[];
  confidenceScopes: Array<{ label: string; value: string; meaning: string }>;
  recommendationEvidence: Array<{ recommendation: string; domain: string; evidence: string[] }>;
  recommendationLimitation?: string;
};

const established = new Set(["improving", "maintained", "declining"]);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function primaryDomain(metrics: CoachExportMetrics): CoachAssessmentDomain["id"] | undefined {
  const goal = metrics.coachingContext?.configuration.primaryObjective;
  if (!goal || goal.lifecycle !== "active" || !goal.value) return undefined;
  const normalized = goal.value.trim().toLowerCase().replace(/[_-]+/g, " ");
  if (/strength/.test(normalized)) return "strength";
  if (/aerobic|endurance|cardio/.test(normalized)) return "aerobic";
  if (/muscle/.test(normalized)) return "muscle";
  return undefined;
}

function domain(
  metrics: CoachExportMetrics,
  input: Omit<CoachAssessmentDomain, "priority"> & { primary?: string }
): CoachAssessmentDomain {
  const primary = primaryDomain(metrics);
  const priority = input.availability === "not_applicable"
    ? "not_applicable"
    : input.primary === "unresolved"
      ? "unresolved"
      : input.id === primary
        ? "primary"
        : "supporting";
  const { primary: _primary, ...rest } = input;
  return { ...rest, priority };
}

function buildDomains(metrics: CoachExportMetrics): CoachAssessmentDomain[] {
  const context = metrics.coachingContext;
  const comparable = metrics.comparableStrengthAssessment?.state ?? "insufficient_comparable_evidence";
  const aggregateAvailable = finite(metrics.strengthSignal.current) || finite(metrics.strengthSignal.delta14d);
  const directStrength = established.has(comparable);
  const strength: CoachAssessmentDomain = domain(metrics, {
    id: "strength", label: "Strength development", availability: directStrength ? "assessable" : aggregateAvailable ? "partially_assessable" : "insufficient_evidence",
    classification: metrics.coachIntelligence?.performanceTrendStatus ?? "Insufficient Data",
    scope: directStrength ? "Fresh comparable exercise evidence; aggregate Strength Signal is separate exposure context." : "Aggregate Strength Signal only; direct comparable performance is not established.",
    freshness: "Uses the freshness and evidence window supplied by the existing comparable-strength resolver.",
    observations: [
      ...(directStrength ? [`Comparable exercise result: ${comparable}.`] : []),
      ...(finite(metrics.strengthSignal.delta14d) ? [`Strength Signal 14-day delta: ${metrics.strengthSignal.delta14d}.`] : []),
    ],
    limitations: directStrength ? ["Comparable exercise evidence does not establish whole-program improvement."] : ["Aggregate Strength Signal alone does not establish direct comparable progression.", ...(aggregateAvailable ? [] : ["No usable strength trend evidence is available."])],
  });

  const mesocycle = metrics.mesocyclePlanning;
  const activeMeso = mesocycle?.status === "active";
  const comparisons = mesocycle?.recentComparisons ?? [];
  const mesoAvailability: AssessmentAvailability = context?.activeMesocycleObjective.ambiguousCandidates?.length
    ? "invalid_context"
    : !activeMeso ? "not_applicable" : comparisons.length ? "assessable" : "insufficient_evidence";
  const meso = domain(metrics, {
    id: "mesocycle", label: "Mesocycle execution", availability: mesoAvailability,
    classification: comparisons.length ? comparisons.map((item) => item.status).join("; ") : activeMeso ? "No linked completed comparison available" : "No active mesocycle",
    scope: mesocycle?.scope ?? "No active mesocycle execution scope.",
    observations: comparisons.slice(0, 4).map((item) => `${item.date}: ${item.status} (${item.comparisonBasis}).`),
    limitations: context?.activeMesocycleObjective.ambiguousCandidates?.length
      ? ["Multiple active mesocycles cover the current date; execution context is ambiguous."]
      : activeMeso ? (mesocycle?.limitations ?? []).concat(comparisons.length ? [] : ["No completed occurrence comparison is available."]) : ["No active mesocycle applies to the current date."],
  });

  const lean = metrics.leanPreservation;
  const strategy = metrics.coachingContext?.bodyCompositionInterpretation ?? "unknown";
  const muscleApplicable = strategy === "fat_loss" || strategy === "muscle_acquisition" || metrics.coachingContext?.activeMesocycleObjective.value?.toLowerCase().includes("muscle") === true;
  const muscle = domain(metrics, {
    id: "muscle", label: "Muscle development and preservation",
    availability: lean?.status === "Insufficient Data" || !lean ? muscleApplicable ? "insufficient_evidence" : "partially_assessable" : "assessable",
    classification: lean?.status ?? "Insufficient Data",
    scope: "Existing Lean Preservation result; preservation evidence does not demonstrate muscle acquisition.",
    ...(lean ? { confidence: { label: lean.confidence, meaning: "Lean Preservation composite confidence, not whole-assessment confidence." } } : {}),
    observations: [...(lean?.evidence.positive ?? []), ...(lean?.evidence.negative ?? [])],
    limitations: ["Stable strength is not evidence of muscle growth.", ...(lean?.status === "Insufficient Data" || !lean ? ["Fresh lean-mass and comparable-performance evidence is insufficient for the existing preservation assessment."] : [])],
  });

  const bodyStrategy = context?.configuration.bodyCompositionStrategy;
  const bodyAvailability: AssessmentAvailability = context?.configurationSource === "invalid"
    ? "invalid_context"
    : strategy === "unknown"
      ? bodyStrategy?.lifecycle === "active" ? "invalid_context" : "unconfigured"
      : metrics.phaseQuality?.finalStatus === "Insufficient Context"
        ? "partially_assessable"
        : Object.values(metrics.bodyEvidenceFreshness ?? {}).some(Boolean) ? "assessable" : "partially_assessable";
  const bodyFresh = Object.entries(metrics.bodyEvidenceFreshness ?? {}).filter(([, fresh]) => fresh).map(([name]) => name);
  const body = domain(metrics, {
    id: "body_composition", label: "Body composition", availability: bodyAvailability,
    primary: strategy === "unknown" ? context?.configurationSource === "invalid" ? "unresolved" : undefined : undefined,
    classification: metrics.phaseQuality?.finalStatus ?? metrics.goalProgress?.status ?? "Descriptive measurements only",
    scope: strategy === "unknown" ? "Measurements remain descriptive; no strategy-specific interpretation is selected." : `Existing interpretation under ${bodyStrategy?.value ?? strategy}.`,
    ...(metrics.bodyConfidence?.overall ? { confidence: { label: metrics.bodyConfidence.overall, meaning: "Body-measurement evidence confidence only." } } : {}),
    freshness: bodyFresh.length ? `Fresh: ${bodyFresh.join(", ")}.` : "No fresh body-composition trend evidence identified.",
    observations: [
      ...(finite(metrics.bodyComp.weight.latest) ? [`Latest recorded weight: ${metrics.bodyComp.weight.latest} lb (descriptive).`] : []),
      ...(finite(metrics.bodyComp.waist.latest) ? [`Latest recorded waist: ${metrics.bodyComp.waist.latest} in (descriptive).`] : []),
      ...(metrics.goalProgress?.rows ?? []).map((row) => `${row.label}: ${row.status}.`),
    ],
    limitations: strategy === "unknown"
      ? [context?.bodyCompositionInterpretationReason ?? "Body-composition strategy is unconfigured; no strategy-specific conclusion is available.", ...(context?.configurationSource === "invalid" ? ["Canonical context is invalid; legacy values were not activated."] : []), ...(bodyStrategy?.lifecycle === "active" ? ["The active strategy has no established analytical interpretation."] : [])]
      : [...(metrics.phaseQuality?.finalStatus === "Insufficient Context" ? metrics.phaseQuality.drivers : []), ...(bodyFresh.length ? [] : ["Measurements may be shown descriptively, but current trend interpretation is limited by missing or stale evidence."])],
  });

  const movementAvailable = metrics.coachIntelligence?.movementQualityStatus !== "Insufficient Data";
  const recoveryAvailable = metrics.coachIntelligence?.recoveryStatus !== "Insufficient Data";
  const training = domain(metrics, {
    id: "training_recovery", label: "Training execution and recovery",
    availability: movementAvailable && recoveryAvailable ? "assessable" : movementAvailable || recoveryAvailable ? "partially_assessable" : "insufficient_evidence",
    classification: `Movement: ${metrics.coachIntelligence?.movementQualityStatus ?? "Insufficient Data"}; recovery: ${metrics.coachIntelligence?.recoveryStatus ?? "Insufficient Data"}`,
    scope: "Recent movement notes and documented fatigue/readiness evidence.",
    observations: [...(metrics.trainingSignals.movementQuality ?? []), ...(metrics.trainingSignals.fatigueReadiness ?? []), ...(metrics.patternSummary.fatigue ?? [])],
    limitations: [
      ...(movementAvailable ? [] : ["No recent movement-quality observations are available."]),
      ...(recoveryAvailable ? [] : ["No fatigue or recovery evidence is available; recovery adequacy is unknown."]),
      "No documented limiter is not equivalent to evidence of adequate recovery.",
    ],
  });

  const aerobicContext = metrics.aerobicBase;
  const windows = aerobicContext ? [aerobicContext.currentWeekToDate, aerobicContext.previousCompleteWeek, aerobicContext.rolling14Days] : [];
  const documented = windows.some((window) => window.exposureStatus === "documented");
  const unquantified = windows.some((window) => window.exposureStatus === "unquantified");
  const hasTarget = Boolean(metrics.aerobicBaseGoalProgress);
  const aerobicAvailability: AssessmentAvailability = documented ? "assessable" : unquantified ? "partially_assessable" : hasTarget ? "insufficient_evidence" : "not_applicable";
  const aerobic = domain(metrics, {
    id: "aerobic", label: "Aerobic development", availability: aerobicAvailability,
    classification: documented ? "Aerobic-base proxy exposure documented" : unquantified ? "Cardio recorded; qualifying proxy unavailable" : hasTarget ? "No qualifying documented aerobic-base exposure" : "No aerobic target or qualifying exposure context",
    scope: "Existing MapMyWalk Zone 3 proxy and aerobic-base target; target completion is exposure reporting, not physiological adaptation.",
    observations: windows.flatMap((window) => window.exposureStatus === "documented" ? [`${window.startLocalDate} to ${window.endLocalDate}: ${window.totalAerobicBaseSeconds} seconds of documented proxy exposure.`] : []),
    limitations: documented ? ["Zone 3 proxy exposure does not establish physiological adaptation."] : unquantified ? ["Recorded cardio lacks usable qualifying proxy evidence."] : hasTarget ? ["No qualifying activity is documented in the available window; this does not establish inactivity or failed adaptation."] : ["No aerobic target is configured and no qualifying exposure is documented."],
  });

  return [strength, meso, muscle, body, training, aerobic].sort((a, b) => {
    const rank = (priority: AssessmentPriority) => priority === "primary" ? 0 : priority === "supporting" ? 1 : priority === "unresolved" ? 2 : 3;
    return rank(a.priority) - rank(b.priority);
  });
}

export function buildCoachAssessmentProjection(
  metrics: CoachExportMetrics,
  recommendationEvidence: CoachAssessmentProjection["recommendationEvidence"]
): CoachAssessmentProjection {
  const domains = buildDomains(metrics);
  const relevant = domains.filter((item) => item.availability !== "not_applicable");
  const assessableDomains = relevant.filter((item) => item.availability === "assessable").map((item) => item.label);
  const limitedDomains = relevant.filter((item) => item.availability !== "assessable").map((item) => item.label);
  const status: CoachAssessmentProjection["coverage"]["status"] = !assessableDomains.length
    ? "insufficient"
    : limitedDomains.length ? "partial" : "complete";
  const context = metrics.coachingContext;
  const configurationSource = context?.configurationSource ?? "missing";
  const confidenceScopes = [
    ...(metrics.bodyConfidence?.overall ? [{ label: "Body measurement confidence", value: metrics.bodyConfidence.overall, meaning: "Confidence in body-measurement evidence, not the overall athlete assessment." }] : []),
    ...(metrics.leanPreservation?.confidence ? [{ label: "Muscle-preservation confidence", value: metrics.leanPreservation.confidence, meaning: "Confidence attached to the existing Lean Preservation composite." }] : []),
    ...(metrics.phaseQuality?.confidence ? [{ label: "Phase interpretation confidence", value: metrics.phaseQuality.confidence, meaning: "Confidence attached to the existing Phase Quality interpretation." }] : []),
    { label: "Configuration completeness", value: configurationSource === "canonical" ? context?.missingEvidence.length ? "Partial" : "Configured" : configurationSource === "invalid" ? "Invalid" : "Unconfigured", meaning: "Configuration state only; no confidence score is calculated." },
  ];
  return {
    coverage: {
      status,
      summary: status === "complete" ? "All relevant domains have an existing assessment." : status === "partial" ? "Some relevant domains are assessable; other domains remain limited or unresolved." : "No relevant domain has enough evidence for a meaningful assessment.",
      assessableDomains,
      limitedDomains,
      notApplicableDomains: domains.filter((item) => item.availability === "not_applicable").map((item) => item.label),
    },
    domains,
    confidenceScopes,
    recommendationEvidence,
    ...(recommendationEvidence.length ? {} : { recommendationLimitation: "No evidence-supported recommendation is available from the current assessment; Mic interpretation is required." }),
  };
}
