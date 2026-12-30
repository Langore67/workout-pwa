import type { ProfileGoalsV1 } from "../../profile/profileGoals";
import type { ResolvedAnalyticalCoachingContext } from "../../profile/coachingContext";
import type { CoachExportMetric, CoachExportWaistToHeight } from "./types";

export type GoalProgressStatus = "Reached" | "On Track" | "Watch" | "Not Available" | "Not Applicable" | "Insufficient Evidence";

export type GoalProgressRow = {
  label: "Weight" | "Body Fat" | "Waist" | "Visceral Fat" | "Waist-to-Height Ratio";
  current: number;
  target: number;
  remaining: number;
  unit: "lb" | "pts" | "in" | "" | "ratio";
  status: GoalProgressStatus;
};

export type GoalProgress = {
  rows: GoalProgressRow[];
  status: GoalProgressStatus;
  goalStates?: Array<{
    key: keyof ProfileGoalsV1;
    label: GoalProgressRow["label"];
    lifecycle: "unconfigured" | "active" | "achieved" | "retired";
    value?: number;
    assessment: "active" | "inactive" | "not_applicable" | "insufficient_evidence";
  }>;
  strategy?: ResolvedAnalyticalCoachingContext["bodyCompositionInterpretation"];
  missingEvidence?: string[];
};

type GoalProgressInput = {
  goals?: ProfileGoalsV1;
  context?: ResolvedAnalyticalCoachingContext;
  evidenceFreshness?: { weight: boolean; waist: boolean; bodyFatPct: boolean; visceralFat?: boolean; leanMass: boolean };
  bodyComp: {
    weight: CoachExportMetric;
    waist: CoachExportMetric;
    bodyFatPct: CoachExportMetric;
    visceralFat?: CoachExportMetric;
    waistToHeight?: CoachExportWaistToHeight;
  };
};

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function buildRow(
  label: GoalProgressRow["label"],
  current: number | null | undefined,
  target: number | null | undefined,
  unit: GoalProgressRow["unit"]
): GoalProgressRow | null {
  if (!finite(current) || !finite(target)) return null;
  const remaining = current - target;

  return {
    label,
    current,
    target,
    remaining,
    unit,
    status: remaining <= 0 ? "Reached" : "On Track",
  };
}

export function buildGoalProgress(input: GoalProgressInput): GoalProgress {
  if (input.context) return buildCanonicalGoalProgress(input);
  return {
    rows: [],
    status: "Insufficient Evidence",
    goalStates: [],
    missingEvidence: ["Canonical coaching context is required to interpret current body-composition goals."],
  };
}

const canonicalGoalLabels: Array<{ key: keyof ProfileGoalsV1; label: GoalProgressRow["label"]; unit: GoalProgressRow["unit"] }> = [
  { key: "targetWeightLb", label: "Weight", unit: "lb" },
  { key: "targetBodyFatPct", label: "Body Fat", unit: "pts" },
  { key: "targetWaistIn", label: "Waist", unit: "in" },
  { key: "targetVisceralFatEstimate", label: "Visceral Fat", unit: "" },
];

function metricFor(input: GoalProgressInput, key: keyof ProfileGoalsV1): CoachExportMetric | undefined {
  if (key === "targetWeightLb") return input.bodyComp.weight;
  if (key === "targetBodyFatPct") return input.bodyComp.bodyFatPct;
  if (key === "targetWaistIn") return input.bodyComp.waist;
  return input.bodyComp.visceralFat;
}

function deltaFor(input: GoalProgressInput, key: keyof ProfileGoalsV1): number | null | undefined {
  return metricFor(input, key)?.delta14d;
}

function goalEvidenceIsFresh(input: GoalProgressInput, key: keyof ProfileGoalsV1): boolean | undefined {
  if (!input.evidenceFreshness) return undefined;
  if (key === "targetWeightLb") return input.evidenceFreshness.weight;
  if (key === "targetBodyFatPct") return input.evidenceFreshness.bodyFatPct;
  if (key === "targetWaistIn") return input.evidenceFreshness.waist;
  return input.evidenceFreshness.visceralFat;
}

function buildCanonicalGoalProgress(input: GoalProgressInput): GoalProgress {
  const context = input.context!;
  const config = context.configuration.individualGoals;
  const goals = canonicalGoalLabels.map(({ key, label }) => ({
    key,
    label,
    configured: config[key],
  }));
  const active = goals.filter((goal) => goal.configured.lifecycle === "active" && typeof goal.configured.value === "number");
  const goalStates: NonNullable<GoalProgress["goalStates"]> = goals.map((goal) => ({
    key: goal.key,
    label: goal.label,
    lifecycle: goal.configured.lifecycle,
    ...(typeof goal.configured.value === "number" ? { value: goal.configured.value } : {}),
    assessment: goal.configured.lifecycle === "active" ? "active" : "inactive",
  }));

  if (!active.length) {
    const unresolvedLegacyGoals = context.configurationSource !== "canonical" && Object.keys(context.legacyEvidence.individualGoals).length > 0;
    const invalidConfiguration = context.configurationSource === "invalid";
    return {
      rows: [],
      status: unresolvedLegacyGoals || invalidConfiguration ? "Insufficient Evidence" : "Not Available",
      strategy: context.bodyCompositionInterpretation,
      goalStates,
      missingEvidence: unresolvedLegacyGoals
        ? ["Legacy body-composition targets exist without canonical lifecycle state; they were not applied."]
        : invalidConfiguration
          ? ["Canonical goal configuration is invalid; legacy values were not applied."]
          : ["No active individual body-composition goals are configured."],
    };
  }
  if (context.bodyCompositionInterpretation === "unknown") {
    return {
      rows: [], status: "Insufficient Evidence", strategy: "unknown", goalStates: goalStates.map((state) => state.lifecycle === "active" ? { ...state, assessment: "insufficient_evidence" } : state),
      missingEvidence: [context.bodyCompositionInterpretationReason ?? "Body-composition strategy is unresolved."],
    };
  }
  if (context.bodyCompositionInterpretation !== "fat_loss") {
    return {
      rows: [], status: "Not Applicable", strategy: context.bodyCompositionInterpretation,
      goalStates: goalStates.map((state) => state.lifecycle === "active" ? { ...state, assessment: "not_applicable" } : state),
      missingEvidence: ["Active individual numeric targets have no approved direction or tolerance for this body-composition strategy."],
    };
  }

  const rows: GoalProgressRow[] = [];
  const missingEvidence: string[] = [];
  for (const goal of active) {
    const target = goal.configured.value as number;
    const metric = metricFor(input, goal.key);
    if (!metric || !finite(metric.latest) || goalEvidenceIsFresh(input, goal.key) !== true) {
      missingEvidence.push(`${goal.label} target is active but its current measurement is unavailable.`);
      const state = goalStates.find((item) => item.key === goal.key);
      if (state) state.assessment = "insufficient_evidence";
      continue;
    }
    const row = buildRow(goal.label, metric.latest, target, canonicalGoalLabels.find((item) => item.key === goal.key)!.unit);
    if (!row) continue;
    const delta = deltaFor(input, goal.key);
    if (row.status !== "Reached") {
      row.status = !finite(delta) ? "Insufficient Evidence" : delta < 0 ? "On Track" : "Watch";
      if (!finite(delta)) missingEvidence.push(`${goal.label} target is active but no current trend evidence is available.`);
    }
    rows.push(row);
  }

  if (!rows.length) return { rows, status: "Insufficient Evidence", strategy: "fat_loss", goalStates, missingEvidence };
  let status: GoalProgressStatus = rows.every((row) => row.status === "Reached")
    ? "Reached"
    : rows.some((row) => row.status === "Watch")
      ? "Watch"
      : rows.some((row) => row.status === "Insufficient Evidence")
        ? "Insufficient Evidence"
        : "On Track";
  if (missingEvidence.length && status === "On Track") status = "Insufficient Evidence";
  return { rows, status, strategy: "fat_loss", goalStates, missingEvidence };
}
