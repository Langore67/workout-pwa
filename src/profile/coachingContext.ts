import { db, type Mesocycle } from "../db";

export const COACHING_CONTEXT_META_KEY = "profile.coachingContext.v1";
export type GoalLifecycle = "unconfigured" | "active" | "achieved" | "retired";
export type GoalValue = string | number;

export interface GoalConfiguration<T extends GoalValue = GoalValue> {
  lifecycle: GoalLifecycle;
  /** Retained when achieved or retired so history is not erased. */
  value?: T;
}

export interface CanonicalGoalConfiguration {
  version: 1;
  primaryObjective: GoalConfiguration<string>;
  bodyCompositionStrategy: GoalConfiguration<string>;
  individualGoals: {
    targetWeightLb: GoalConfiguration<number>;
    targetBodyFatPct: GoalConfiguration<number>;
    targetWaistIn: GoalConfiguration<number>;
    targetVisceralFatEstimate: GoalConfiguration<number>;
  };
  updatedAt: number;
}

export interface CanonicalCoachingContext {
  configuration: CanonicalGoalConfiguration;
  configurationSource: "canonical" | "missing" | "invalid";
  legacyEvidence: {
    sources: string[];
    primaryObjective?: string;
    individualGoals: Record<string, number>;
  };
  activeMesocycleObjective: {
    lifecycle: "unconfigured" | "active";
    value?: string;
    provenance?: { mesocycleId: string; name: string; startDate: string; endDate: string };
    ambiguousCandidates?: Array<{ mesocycleId: string; name: string }>;
  };
  missingEvidence: string[];
}

export type BodyCompositionInterpretation = "fat_loss" | "maintenance" | "muscle_acquisition" | "unknown";
export interface ResolvedAnalyticalCoachingContext extends CanonicalCoachingContext {
  bodyCompositionInterpretation: BodyCompositionInterpretation;
  bodyCompositionInterpretationReason?: string;
}

const emptyGoal = <T extends GoalValue = GoalValue>(): GoalConfiguration<T> => ({ lifecycle: "unconfigured" });
export function emptyCanonicalGoalConfiguration(): CanonicalGoalConfiguration {
  return {
    version: 1,
    primaryObjective: emptyGoal(),
    bodyCompositionStrategy: emptyGoal(),
    individualGoals: {
      targetWeightLb: emptyGoal(), targetBodyFatPct: emptyGoal(),
      targetWaistIn: emptyGoal(), targetVisceralFatEstimate: emptyGoal(),
    },
    updatedAt: 0,
  };
}

const lifecycles = new Set<GoalLifecycle>(["unconfigured", "active", "achieved", "retired"]);
function normalizeGoal<T extends GoalValue>(raw: unknown, numeric: boolean): GoalConfiguration<T> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Record<string, unknown>;
  if (!lifecycles.has(row.lifecycle as GoalLifecycle)) return undefined;
  if (row.value === undefined || row.value === null || row.value === "") return row.lifecycle === "unconfigured" ? { lifecycle: "unconfigured" } : undefined;
  const value = numeric ? Number(row.value) : row.value;
  if (numeric ? (typeof value !== "number" || !Number.isFinite(value) || value <= 0) : typeof value !== "string" || !value.trim()) return undefined;
  return { lifecycle: row.lifecycle as GoalLifecycle, value: value as T };
}

export function normalizeCanonicalGoalConfiguration(raw: unknown): CanonicalGoalConfiguration | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Record<string, unknown>;
  const goals = row.individualGoals as Record<string, unknown> | undefined;
  const primaryObjective = normalizeGoal<string>(row.primaryObjective, false);
  const bodyCompositionStrategy = normalizeGoal<string>(row.bodyCompositionStrategy, false);
  const targetWeightLb = normalizeGoal<number>(goals?.targetWeightLb, true);
  const targetBodyFatPct = normalizeGoal<number>(goals?.targetBodyFatPct, true);
  const targetWaistIn = normalizeGoal<number>(goals?.targetWaistIn, true);
  const targetVisceralFatEstimate = normalizeGoal<number>(goals?.targetVisceralFatEstimate, true);
  if (row.version !== 1 || !primaryObjective || !bodyCompositionStrategy || !targetWeightLb || !targetBodyFatPct || !targetWaistIn || !targetVisceralFatEstimate) return undefined;
  return {
    version: 1, primaryObjective, bodyCompositionStrategy,
    individualGoals: { targetWeightLb, targetBodyFatPct, targetWaistIn, targetVisceralFatEstimate },
    updatedAt: typeof row.updatedAt === "number" && Number.isFinite(row.updatedAt) ? row.updatedAt : 0,
  };
}

export async function getCanonicalGoalConfiguration(): Promise<{ configuration: CanonicalGoalConfiguration; source: "canonical" | "missing" | "invalid" }> {
  const row = await db.app_meta.get(COACHING_CONTEXT_META_KEY);
  if (!row) return { configuration: emptyCanonicalGoalConfiguration(), source: "missing" };
  try {
    const configuration = normalizeCanonicalGoalConfiguration(JSON.parse(row.valueJson ?? ""));
    return configuration ? { configuration, source: "canonical" } : { configuration: emptyCanonicalGoalConfiguration(), source: "invalid" };
  } catch {
    return { configuration: emptyCanonicalGoalConfiguration(), source: "invalid" };
  }
}

export async function setCanonicalGoalConfiguration(raw: CanonicalGoalConfiguration): Promise<CanonicalGoalConfiguration> {
  const normalized = normalizeCanonicalGoalConfiguration({ ...raw, updatedAt: Date.now() });
  if (!normalized) throw new Error("Goal configuration is incomplete or invalid.");
  await db.transaction("rw", db.app_meta, async () => {
    await db.app_meta.put({ key: COACHING_CONTEXT_META_KEY, valueJson: JSON.stringify(normalized), updatedAt: normalized.updatedAt });
  });
  return normalized;
}

function localDate(timestamp: number) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function resolveActiveMesocycleObjective(plans: readonly Mesocycle[], asOf: number) {
  const date = localDate(asOf);
  const matches = plans.filter(row => row.status === "active" && row.startDate <= date && row.endDate >= date);
  if (matches.length > 1) return {
    lifecycle: "unconfigured" as const,
    ambiguousCandidates: matches.map(plan => ({ mesocycleId: plan.id, name: plan.name })),
  };
  const plan = matches[0];
  return plan ? {
    lifecycle: "active" as const,
    ...(plan.objective?.trim() ? { value: plan.objective } : {}),
    provenance: { mesocycleId: plan.id, name: plan.name, startDate: plan.startDate, endDate: plan.endDate },
  } : { lifecycle: "unconfigured" as const };
}

async function readLegacyEvidence(storage: Storage | undefined = typeof localStorage !== "undefined" ? localStorage : undefined) {
  const sources: string[] = [];
  let appMetaGoals: Record<string, number> = {};
  try {
    const row = await db.app_meta.get("profile.goals.v1");
    if (row?.valueJson) {
      const parsed = JSON.parse(row.valueJson) as Record<string, unknown>;
      for (const key of ["targetWeightLb", "targetBodyFatPct", "targetWaistIn", "targetVisceralFatEstimate"]) {
        const value = Number(parsed[key]);
        if (parsed[key] !== "" && parsed[key] != null && Number.isFinite(value) && value > 0) appMetaGoals[key] = value;
      }
      if (Object.keys(appMetaGoals).length) sources.push("app_meta.profile.goals.v1");
    }
  } catch { /* Legacy evidence is optional; report only sources actually read. */ }
  try {
    const raw = storage?.getItem("workout_pwa_profile_v1");
    if (!raw) return { sources, individualGoals: appMetaGoals };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const individualGoals: Record<string, number> = { ...appMetaGoals };
    for (const key of ["targetWeightLb", "targetBodyFatPct", "targetWaistIn", "targetVisceralFatEstimate"]) {
      const value = Number(parsed[key]);
      if (parsed[key] !== "" && parsed[key] != null && Number.isFinite(value) && value > 0) individualGoals[key] = value;
    }
    if (typeof parsed.primaryGoal === "string" && parsed.primaryGoal.trim()) sources.push("localStorage.workout_pwa_profile_v1.primaryGoal");
    if (["targetWeightLb", "targetBodyFatPct"].some(key => parsed[key] !== "" && parsed[key] != null && Number.isFinite(Number(parsed[key])))) sources.push("localStorage.workout_pwa_profile_v1");
    return { sources, ...(typeof parsed.primaryGoal === "string" && parsed.primaryGoal.trim() ? { primaryObjective: parsed.primaryGoal.trim() } : {}), individualGoals };
  } catch {
    return { sources, individualGoals: appMetaGoals };
  }
}

export async function resolveCanonicalCoachingContext(asOf = Date.now()): Promise<CanonicalCoachingContext> {
  const [{ configuration, source }, plans] = await Promise.all([getCanonicalGoalConfiguration(), db.mesocycles.toArray()]);
  const activeMesocycleObjective = resolveActiveMesocycleObjective(plans, asOf);
  const legacyEvidence = await readLegacyEvidence();
  const missingEvidence: string[] = [];
  if (configuration.primaryObjective.lifecycle === "unconfigured") missingEvidence.push("primary training objective is unconfigured");
  if (activeMesocycleObjective.lifecycle === "unconfigured") missingEvidence.push("no active mesocycle covers the current date");
  if (activeMesocycleObjective.ambiguousCandidates) missingEvidence.push("multiple active mesocycles cover the current date; objective resolution is ambiguous");
  else if (activeMesocycleObjective.lifecycle === "active" && !activeMesocycleObjective.value) missingEvidence.push("active mesocycle objective is missing");
  if (configuration.bodyCompositionStrategy.lifecycle === "unconfigured") missingEvidence.push("body-composition strategy is unconfigured");
  if (source === "invalid") missingEvidence.push("canonical goal configuration is invalid; legacy values were not applied");
  return { configuration, configurationSource: source, legacyEvidence, activeMesocycleObjective, missingEvidence };
}

/**
 * Resolve only explicit body-strategy values. Primary and mesocycle objectives
 * remain independent context and never choose a body-composition strategy.
 */
export function resolveBodyCompositionInterpretation(context: CanonicalCoachingContext): {
  value: BodyCompositionInterpretation;
  reason?: string;
} {
  if (context.configurationSource !== "canonical") {
    return {
      value: "unknown",
      reason: context.configurationSource === "invalid"
        ? "Canonical coaching context is invalid; body-composition strategy is unresolved."
        : "Canonical body-composition strategy is not configured.",
    };
  }
  const strategy = context.configuration.bodyCompositionStrategy;
  if (strategy.lifecycle !== "active" || !strategy.value) {
    return { value: "unknown", reason: `Body-composition strategy is ${strategy.lifecycle}.` };
  }
  const normalized = strategy.value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (["fat loss", "cut", "weight loss"].includes(normalized)) return { value: "fat_loss" };
  if (["maintenance", "maintain", "weight maintenance"].includes(normalized)) return { value: "maintenance" };
  if (["muscle acquisition", "muscle gain", "bulk"].includes(normalized)) return { value: "muscle_acquisition" };
  return { value: "unknown", reason: `Active body-composition strategy “${strategy.value}” has no established analytical interpretation.` };
}

export async function resolveAnalyticalCoachingContext(asOf = Date.now()): Promise<ResolvedAnalyticalCoachingContext> {
  const context = await resolveCanonicalCoachingContext(asOf);
  const interpretation = resolveBodyCompositionInterpretation(context);
  return {
    ...context,
    bodyCompositionInterpretation: interpretation.value,
    ...(interpretation.reason ? { bodyCompositionInterpretationReason: interpretation.reason } : {}),
  };
}
