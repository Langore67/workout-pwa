import type { CoachExportMetrics } from "./types";
import type { CoachAssessmentProjection } from "./coachAssessment";

export type CoachIntelligence = {
  fatLossStatus: "On Track" | "Watch" | "Off Track" | "Not Applicable" | "Insufficient Data";
  musclePreservationStatus: "Strong" | "Acceptable" | "Watch" | "Poor" | "Insufficient Data";
  trainingStatus: "Progressing" | "Stable" | "Mixed" | "Regressing";
  performanceTrendStatus: "Improving" | "Stable" | "Mixed" | "Regressing" | "Insufficient Data";
  movementQualityStatus: "Improving" | "Stable" | "Watch" | "Mixed" | "Insufficient Data";
  recoveryStatus: "Good" | "Watch" | "Poor" | "Insufficient Data";
  overallStatus: "On Track" | "Watch" | "Intervene" | "Insufficient Data";
  confidence: "High" | "Moderate" | "Low";
  summary?: string;
  biggestWin?: string | null;
  biggestRisk?: string | null;
  positives: string[];
  watchItems: string[];
  recommendations: string[];
  recommendationEvidence: CoachAssessmentProjection["recommendationEvidence"];
  narrative: string[];
};

type Direction = "down" | "flat" | "up" | "unknown";

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function direction(delta: number | null | undefined, threshold: number): Direction {
  if (!finite(delta)) return "unknown";
  if (delta < -threshold) return "down";
  if (delta > threshold) return "up";
  return "flat";
}

function unique(items: string[], limit?: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const text = String(item ?? "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (limit && out.length >= limit) break;
  }
  return out;
}

function strengthTrend(metrics: CoachExportMetrics): "improving" | "stable" | "slipping" | "declining" | "unknown" {
  const delta = metrics.strengthSignal.delta14d;
  if (!finite(delta)) return "unknown";
  if (delta > 0.03) return "improving";
  if (delta >= -0.03) return "stable";
  if (delta >= -0.08) return "slipping";
  return "declining";
}

function aggressiveCut(metrics: CoachExportMetrics): boolean {
  if (metrics.coachingContext?.bodyCompositionInterpretation !== "fat_loss") return false;
  if (metrics.bodyEvidenceFreshness?.weight !== true) return false;
  const delta = metrics.bodyComp.weight.delta14d;
  const latest = metrics.bodyComp.weight.latest;
  if (!finite(delta)) return false;
  if (delta <= -3) return true;
  return finite(latest) && latest > 0 && delta / latest <= -0.015;
}

function classifyFatLoss(metrics: CoachExportMetrics): {
  status: CoachIntelligence["fatLossStatus"];
  explanation: string;
  positives: string[];
  watchItems: string[];
} {
  const strategy = metrics.coachingContext?.bodyCompositionInterpretation;
  if (strategy !== "fat_loss") {
    const status = strategy === "maintenance" || strategy === "muscle_acquisition" ? "Not Applicable" : "Insufficient Data";
    const explanation = strategy === "unknown"
      ? metrics.coachingContext?.bodyCompositionInterpretationReason ?? "Body-composition strategy is unresolved; no fat-loss intent was inferred."
      : "Fat-loss progress is not evaluated under the configured body-composition strategy.";
    return { status, explanation, positives: [], watchItems: [] };
  }
  const fresh = metrics.bodyEvidenceFreshness;
  const weight = fresh?.weight !== true ? "unknown" : direction(metrics.bodyComp.weight.delta14d, 0.5);
  const waist = fresh?.waist !== true ? "unknown" : direction(metrics.bodyComp.waist.delta14d, 0.25);
  const bf = fresh?.bodyFatPct !== true ? "unknown" : direction(metrics.bodyComp.bodyFatPct.delta14d, 0.3);
  const positives: string[] = [];
  const watchItems: string[] = [];

  if (weight === "unknown" && waist === "unknown" && bf === "unknown") {
    return { status: "Insufficient Data", explanation: "No fresh body-composition trend evidence is available for the active fat-loss strategy.", positives, watchItems: ["Current body-composition trends are missing or stale."] };
  }

  if (weight === "down") positives.push("Body weight is decreasing");
  if (waist === "down") positives.push("Waist is decreasing");
  if (bf === "down") positives.push("Body-fat trend is improving");
  if (weight === "up") watchItems.push("Body weight is rising");
  if (waist === "up") watchItems.push("Waist is increasing");
  if (bf === "up") watchItems.push("Body-fat trend is worsening");
  if (weight === "down" && waist === "down") {
    return {
      status: "On Track",
      explanation: "Weight and waist are moving in the intended direction.",
      positives,
      watchItems,
    };
  }

  if (weight === "down" || waist === "down" || bf === "down") {
    return {
      status: "Watch",
      explanation: "Fat-loss evidence is present, but not all body-composition signals agree yet.",
      positives,
      watchItems,
    };
  }

  return { status: "Off Track", explanation: "Fresh body-composition evidence is not yet showing the intended fat-loss trend.", positives, watchItems };
}

function trainingEvidenceText(metrics: CoachExportMetrics) {
  const movementText = metrics.trainingSignals.movementQuality.join(" ");
  const stimulusText = metrics.trainingSignals.stimulusCoverage.join(" ");
  const fatigueText = [
    ...metrics.trainingSignals.fatigueReadiness,
    ...metrics.patternSummary.fatigue,
  ].join(" ");
  const patternText = [
    ...metrics.patternSummary.movementQuality,
    ...metrics.patternSummary.constraints,
    ...metrics.patternSummary.progression,
  ].join(" ");

  return {
    movementText,
    stimulusText,
    fatigueText,
    patternText,
    allText: [movementText, stimulusText, fatigueText, patternText].join(" "),
  };
}

function classifyPerformanceTrend(metrics: CoachExportMetrics): {
  status: CoachIntelligence["performanceTrendStatus"];
  explanation: string;
  positives: string[];
  watchItems: string[];
} {
  const strength = strengthTrend(metrics);
  const comparable = metrics.comparableStrengthAssessment?.state ?? "insufficient_comparable_evidence";
  const positives: string[] = [];
  const watchItems: string[] = [];

  if (strength === "improving") positives.push("Strength Signal is improving");
  else if (strength === "stable") positives.push("Strength Signal is stable");
  else if (strength === "slipping") watchItems.push("Strength Signal is modestly below recent best");
  else if (strength === "declining") watchItems.push("Aggregate Strength Signal is below recent trend");

  if (comparable === "improving") positives.push("Comparable exercise performance is improving");
  else if (comparable === "maintained") positives.push("Comparable exercise performance is maintained");
  else if (comparable === "declining") watchItems.push("Comparable exercise performance decline is supported");
  else if (comparable === "mixed_evidence") watchItems.push("Comparable exercise evidence is mixed");
  else watchItems.push("Comparable exercise evidence is insufficient");

  if (strength === "unknown" && comparable === "insufficient_comparable_evidence") {
    return { status: "Insufficient Data", explanation: "Performance trend needs more strength or performance evidence.", positives, watchItems };
  }
  if (comparable === "declining") {
    return { status: "Regressing", explanation: "Fresh direct exercise comparisons support a performance decline; aggregate Strength Signal is retained as exposure context.", positives, watchItems };
  }
  if (comparable === "mixed_evidence") {
    return { status: "Mixed", explanation: "Fresh direct exercise comparisons disagree; aggregate Strength Signal does not resolve comparable strength preservation.", positives, watchItems };
  }
  if (comparable === "improving") {
    return { status: strength === "declining" ? "Mixed" : "Improving", explanation: strength === "declining" ? "Comparable exercises improved while aggregate performance or exposure declined." : "Comparable exercise performance is improving.", positives, watchItems };
  }
  if (comparable === "maintained") {
    return { status: strength === "declining" ? "Mixed" : "Stable", explanation: strength === "declining" ? "Comparable exercises were maintained while aggregate performance or exposure declined." : "Comparable exercise performance is maintained.", positives, watchItems };
  }
  return { status: "Mixed", explanation: "Aggregate performance or exposure changed, but fresh direct comparisons are insufficient to establish strength maintenance or regression.", positives, watchItems };
}

function classifyMovementQuality(metrics: CoachExportMetrics): {
  status: CoachIntelligence["movementQualityStatus"];
  explanation: string;
  positives: string[];
  watchItems: string[];
} {
  const { movementText, fatigueText, allText } = trainingEvidenceText(metrics);
  const positives: string[] = [];
  const watchItems: string[] = [];

  if (/improved|improving|breakthrough|clean|solid|consistent|strong/i.test(movementText)) {
    positives.push("Recent movement notes include positive execution signals");
  }
  if (/terminal reps|terminal-rep|later-set fatigue|fatigue/i.test(fatigueText)) {
    watchItems.push("Terminal-rep quality dropped under fatigue");
  }
  if (/press|pressing|bench|overhead/i.test(fatigueText) && /fatigue|terminal|later/i.test(fatigueText)) {
    watchItems.push("Pressing endurance limited later sets");
  }
  if (/pain|twinge|joint feedback|stopped due to|sensitive|sensitivity/i.test(allText)) {
    watchItems.push("Joint feedback or pain affected movement quality");
  }
  if (/form breakdown|form breaking|range shortened|reduced range|rom|lost position/i.test(allText)) {
    watchItems.push("Form or range of motion changed under fatigue");
  }
  if (/technique|probe|rejected/i.test(allText)) {
    watchItems.push("Technique/probe variation was rejected");
  }
  if (/equipment/i.test(allText)) {
    watchItems.push("Equipment issue identified");
  }

  if (!allText.trim()) {
    return { status: "Insufficient Data", explanation: "Movement quality needs more recent session-note evidence.", positives, watchItems };
  }
  if (watchItems.some((item) => /Joint feedback|pain|Form|range of motion|Technique\/probe|Equipment/i.test(item))) {
    return { status: "Watch", explanation: "Recent session notes show movement-quality constraints to monitor.", positives, watchItems };
  }
  if (positives.length && watchItems.length) {
    return { status: "Mixed", explanation: "Recent sessions include both positive execution signals and movement-quality watch items.", positives, watchItems };
  }
  if (watchItems.length) {
    return { status: "Watch", explanation: "Recent session notes show movement-quality constraints to monitor.", positives, watchItems };
  }
  if (positives.length) {
    return { status: "Improving", explanation: "Recent movement notes show cleaner or improving execution.", positives, watchItems };
  }
  return { status: "Stable", explanation: "No major movement-quality limiter is visible in recent session notes.", positives, watchItems };
}

function legacyTrainingStatus(
  performance: ReturnType<typeof classifyPerformanceTrend>,
  movement: ReturnType<typeof classifyMovementQuality>
): CoachIntelligence["trainingStatus"] {
  if (performance.status === "Regressing" && movement.status === "Watch") return "Regressing";
  if (performance.status === "Improving" && (movement.status === "Improving" || movement.status === "Stable")) return "Progressing";
  if (performance.status === "Stable" && movement.status !== "Watch") return "Stable";
  return "Mixed";
}

function classifyRecovery(metrics: CoachExportMetrics): {
  status: CoachIntelligence["recoveryStatus"];
  explanation: string;
  positives: string[];
  watchItems: string[];
} {
  const fatigueCount = metrics.trainingSignals.fatigueReadiness.length + metrics.patternSummary.fatigue.length;
  const hydrationLabel = String(metrics.hydration.confidenceLabel ?? "").toLowerCase();
  const hydrationConfidence = metrics.bodyConfidence?.hydration;
  const positives: string[] = [];
  const watchItems: string[] = [];

  if (hydrationLabel === "high" || hydrationConfidence === "high") positives.push("Hydration confidence is high");
  if ((hydrationLabel === "low" || metrics.hydration.distortionLikely) && hydrationConfidence !== "high") {
    watchItems.push("Hydration confidence is low");
  }
  if (fatigueCount >= 2) watchItems.push("Repeated fatigue signals are present");

  if (fatigueCount === 0 && watchItems.length === 0) return { status: "Insufficient Data", explanation: "No documented fatigue or recovery observations are available; recovery adequacy is unknown.", positives, watchItems };

  if (watchItems.length >= 3) return { status: "Poor", explanation: "Recovery evidence is constrained by hydration uncertainty and repeated fatigue.", positives, watchItems };
  if (watchItems.length === 1) return { status: "Watch", explanation: "Recovery is mostly manageable, but one recovery signal needs monitoring.", positives, watchItems };
  if (watchItems.length === 2) return { status: "Watch", explanation: "Recovery is constrained by hydration uncertainty and repeated fatigue, but not enough to call it poor yet.", positives, watchItems };
  return { status: "Good", explanation: "No major recovery limiter is visible in the export evidence.", positives, watchItems };
}

function recommendationSet(metrics: CoachExportMetrics, movement: ReturnType<typeof classifyMovementQuality>): CoachAssessmentProjection["recommendationEvidence"] {
  const recommendations: CoachAssessmentProjection["recommendationEvidence"] = [];
  if (aggressiveCut(metrics)) recommendations.push({ recommendation: "Keep progression conservative while the cut rate is aggressive.", domain: "Body composition and muscle preservation", evidence: ["Fresh weight evidence meets the existing aggressive-cut condition.", ...(metrics.leanPreservation?.evidence.negative ?? [])] });
  if (movement.watchItems.some((item) => /Pressing endurance/i.test(item))) {
    recommendations.push({ recommendation: "Monitor pressing endurance and stop sets before terminal-rep quality breaks down.", domain: "Training execution", evidence: movement.watchItems.filter((item) => /Pressing endurance/i.test(item)) });
  }
  if (movement.watchItems.some((item) => /Technique\/probe/i.test(item))) {
    recommendations.push({ recommendation: "Do not progress rejected technique/probe variations until execution is clean.", domain: "Training execution", evidence: movement.watchItems.filter((item) => /Technique\/probe/i.test(item)) });
  }
  const seen = new Set<string>();
  return recommendations.filter((item) => {
    const key = item.recommendation.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

function chooseBiggestWin(
  metrics: CoachExportMetrics,
  fatLoss: ReturnType<typeof classifyFatLoss>,
  performance: ReturnType<typeof classifyPerformanceTrend>,
  movement: ReturnType<typeof classifyMovementQuality>
): string | null {
  const validatedLearnings = metrics.coachingMemory?.validatedLearnings ?? [];
  const preferredLearning = validatedLearnings.find((item) =>
    /(reinforced|grounded|breakthrough|validated|clicked|smoother|cleaner|better control|strong .*stimulus|successful substitution|replacement worked|repeatable)/i.test(
      item.text
    )
  );
  if (preferredLearning) return preferredLearning.text;

  const positiveSignal =
    performance.positives[0] ??
    movement.positives[0] ??
    fatLoss.positives[0] ??
    metrics.leanPreservation?.evidence.positive[0] ??
    null;
  if (positiveSignal) return positiveSignal;

  if (metrics.goalProgress?.status === "On Track") return "Goal trajectory is moving in the right direction.";
  return null;
}

function chooseBiggestRisk(
  metrics: CoachExportMetrics,
  fatLoss: ReturnType<typeof classifyFatLoss>,
  performance: ReturnType<typeof classifyPerformanceTrend>,
  movement: ReturnType<typeof classifyMovementQuality>,
  recovery: ReturnType<typeof classifyRecovery>
): string | null {
  if (metrics.leanPreservation?.status === "Watch" || metrics.leanPreservation?.status === "Poor") {
    return aggressiveCut(metrics)
      ? "The current rate of weight loss may outpace the muscle-preservation margin if fatigue or strength pressure worsens."
      : "Lean-preservation risk remains elevated until performance and hydration stabilize.";
  }

  if (performance.status === "Regressing") {
    return "Fresh direct exercise comparisons support declining performance; monitor before pushing load.";
  }

  const movementRisk = movement.watchItems[0];
  if (movementRisk) return movementRisk;

  if (recovery.status === "Watch" || recovery.status === "Poor") {
    return recovery.watchItems[0] ?? "Recovery remains a constraint.";
  }

  if (fatLoss.status === "Watch" || fatLoss.status === "Off Track") {
    return fatLoss.watchItems[0] ?? "Fat-loss evidence is not yet fully aligned.";
  }

  return null;
}

function buildSummaryNarrative(
  metrics: CoachExportMetrics,
  intelligence: Pick<CoachIntelligence, "fatLossStatus" | "musclePreservationStatus" | "performanceTrendStatus" | "movementQualityStatus" | "recoveryStatus" | "overallStatus">
): string {
  const parts: string[] = [];
  if (metrics.goalProgress?.status === "On Track" && intelligence.fatLossStatus === "On Track") {
    parts.push("Goal trajectory is moving in the right direction.");
  }
  if (aggressiveCut(metrics)) parts.push("The cut rate is aggressive.");
  if (intelligence.overallStatus === "On Track") parts.push("The export is broadly on track.");
  if (intelligence.overallStatus === "Watch") parts.push("The export is on watch.");
  if (intelligence.overallStatus === "Intervene") parts.push("The export needs intervention.");
  if (intelligence.musclePreservationStatus === "Watch" || intelligence.musclePreservationStatus === "Poor") {
    parts.push("Muscle-preservation risk is still a watch item, not confirmed loss.");
  }
  if (intelligence.performanceTrendStatus === "Mixed" || intelligence.performanceTrendStatus === "Regressing") {
    parts.push("Recent performance evidence is mixed enough to keep progression conservative.");
  }
  if (intelligence.movementQualityStatus === "Watch" || intelligence.movementQualityStatus === "Mixed") {
    parts.push("Movement quality still has an unresolved watch item.");
  }
  if (metrics.bodyConfidence?.hydration === "low") {
    parts.push("Hydration uncertainty is still limiting confidence in impedance-based signals.");
  }
  return unique(parts, 3).join(" ");
}

export function buildCoachIntelligence(metrics: CoachExportMetrics): CoachIntelligence {
  const fatLoss = classifyFatLoss(metrics);
  const performance = classifyPerformanceTrend(metrics);
  const movement = classifyMovementQuality(metrics);
  const trainingStatus = legacyTrainingStatus(performance, movement);
  const recovery = classifyRecovery(metrics);
  const recommendations = recommendationSet(metrics, movement);
  const bodyConfidence = metrics.bodyConfidence;
  const muscleStatus = metrics.leanPreservation?.status ?? "Insufficient Data";
  const bodyConfidenceInputs = [
    metrics.bodyEvidenceFreshness?.weight ? metrics.bodyComp.weight.delta14d : null,
    metrics.bodyEvidenceFreshness?.waist ? metrics.bodyComp.waist.delta14d : null,
    metrics.bodyEvidenceFreshness?.leanMass ? metrics.bodyComp.leanMass.delta14d : null,
  ].filter(finite).length;
  const comparableConclusionSupported = ["improving", "maintained", "declining"].includes(metrics.comparableStrengthAssessment?.state ?? "");

  let overallStatus: CoachIntelligence["overallStatus"] =
    fatLoss.status === "Insufficient Data" || fatLoss.status === "Not Applicable" ? "Insufficient Data" : "Watch";
  if (fatLoss.status === "On Track" && (muscleStatus === "Strong" || muscleStatus === "Acceptable") && trainingStatus !== "Regressing") {
    overallStatus = aggressiveCut(metrics) || recovery.status === "Watch" ? "Watch" : "On Track";
  }
  if (fatLoss.status === "Not Applicable" && (muscleStatus === "Strong" || muscleStatus === "Acceptable") && trainingStatus !== "Regressing") {
    overallStatus = recovery.status === "Watch" ? "Watch" : "On Track";
  }
  if (fatLoss.status === "Off Track" || muscleStatus === "Poor" || trainingStatus === "Regressing" || recovery.status === "Poor") {
    overallStatus = "Intervene";
  }

  const confidence: CoachIntelligence["confidence"] =
    bodyConfidence?.overall === "low"
      ? "Low"
      : bodyConfidenceInputs >= 3 && metrics.leanPreservation?.confidence === "High" && comparableConclusionSupported
        ? "High"
        : bodyConfidenceInputs >= 2
          ? "Moderate"
          : "Low";

  const muscleExplanation =
    muscleStatus === "Strong"
      ? "Lean-mass and performance evidence support strong muscle preservation."
      : muscleStatus === "Acceptable"
        ? "Lean-mass estimate is not perfect, but performance and waist evidence support acceptable preservation."
      : muscleStatus === "Poor"
          ? bodyConfidence?.leanMass === "low"
            ? "Lean-mass confidence is limited, so the muscle-preservation warning is cautious rather than definitive."
            : "Lean-mass estimate and comparable performance evidence both indicate elevated muscle-preservation risk."
          : muscleStatus === "Insufficient Data"
            ? "Comparable strength and fresh lean-mass evidence are insufficient to assess muscle preservation."
            : "Muscle-preservation evidence needs monitoring before increasing training pressure.";

  const positives = unique([
    ...fatLoss.positives,
    ...(metrics.leanPreservation?.evidence.positive ?? []),
    ...performance.positives,
    ...movement.positives,
    ...recovery.positives,
  ], 8);

  const watchItems = unique([
    ...fatLoss.watchItems,
    ...(metrics.leanPreservation?.evidence.negative ?? []),
    ...performance.watchItems,
    ...movement.watchItems,
    ...recovery.watchItems,
  ], 8);

  const biggestWin = chooseBiggestWin(metrics, fatLoss, performance, movement);
  const biggestRisk = chooseBiggestRisk(metrics, fatLoss, performance, movement, recovery);
  const summary = buildSummaryNarrative(metrics, {
    fatLossStatus: fatLoss.status,
    musclePreservationStatus: muscleStatus,
    performanceTrendStatus: performance.status,
    movementQualityStatus: movement.status,
    recoveryStatus: recovery.status,
    overallStatus,
  });

  return {
    fatLossStatus: fatLoss.status,
    musclePreservationStatus: muscleStatus,
    trainingStatus,
    performanceTrendStatus: performance.status,
    movementQualityStatus: movement.status,
    recoveryStatus: recovery.status,
    overallStatus,
    confidence,
    summary,
    biggestWin,
    biggestRisk,
    positives,
    watchItems,
    recommendations: recommendations.map((item) => item.recommendation),
    recommendationEvidence: recommendations,
    narrative: [
      `${fatLoss.status === "Not Applicable" ? "Body Composition" : fatLoss.status === "Insufficient Data" ? "Body Composition" : "Fat Loss"}: ${fatLoss.explanation}`,
      `Muscle Preservation: ${muscleExplanation}`,
      `Performance Trend: ${performance.explanation}`,
      `Movement Quality: ${movement.explanation}`,
      `Recovery: ${recovery.explanation}`,
    ],
  };
}

export function clarifyCoachExportLine(line: string): string {
  const text = String(line ?? "").trim();
  if (!text) return text;
  if (/Load looked too heavy/i.test(text)) {
    if (/equipment/i.test(text)) return "Equipment issue identified";
    if (/technique|probe|rejected/i.test(text)) return "Technique/probe variation was rejected";
    if (/press|bench|overhead/i.test(text)) return "Pressing endurance limited later sets";
    if (/terminal|fatigue|later/i.test(text)) return "Terminal-rep quality dropped";
    return "Terminal-rep quality dropped";
  }
  if (/technique|probe|rejected/i.test(text)) return text.replace(/Load looked too heavy/gi, "Technique/probe variation was rejected");
  return text;
}
