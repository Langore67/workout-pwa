import { expect, test } from "@playwright/test";
import { applyCanonicalPreservationPresentation } from "../src/domain/coaching/structuredStrengthPresentation";
import { formatCoachReportText } from "../src/lib/coachReport/formatCoachReportText";
import { emptyCanonicalGoalConfiguration, type ResolvedAnalyticalCoachingContext } from "../src/profile/coachingContext";
import { resetDexieDb } from "./helpers/dbSeed";

function context(strategy: "Fat Loss" | "Maintenance" | "Muscle Acquisition" | undefined): ResolvedAnalyticalCoachingContext {
  const configuration = emptyCanonicalGoalConfiguration();
  configuration.primaryObjective = { lifecycle: "active", value: "Maximal Strength" };
  configuration.individualGoals.targetWeightLb = { lifecycle: "retired", value: 167 };
  if (strategy) configuration.bodyCompositionStrategy = { lifecycle: "active", value: strategy };
  return {
    configuration,
    configurationSource: "canonical",
    legacyEvidence: { sources: ["synthetic legacy fixture"], primaryObjective: "Bodybuilding", individualGoals: { targetWeightLb: 167 } },
    activeMesocycleObjective: { lifecycle: "active", value: "Muscle Acquisition", provenance: { mesocycleId: "synthetic-m1", name: "Synthetic M1", startDate: "2026-12-01", endDate: "2027-02-01" } },
    missingEvidence: [],
    bodyCompositionInterpretation: strategy === "Fat Loss" ? "fat_loss" : strategy === "Maintenance" ? "maintenance" : strategy === "Muscle Acquisition" ? "muscle_acquisition" : "unknown",
    ...(!strategy ? { bodyCompositionInterpretationReason: "Synthetic strategy is unconfigured." } : {}),
  };
}

test("Coach Export preserves independent objectives and clearly labels a retired target", () => {
  const report = {
    generatedAt: "Synthetic",
    snapshot: { status: "Insufficient Data", confidence: "Low", why: "Synthetic evidence gap", today: "Review" },
    coachingContext: context("Maintenance"),
    goals: {
      targets: [],
      lifecycleStates: [
        { key: "targetWeightLb", label: "Weight", lifecycle: "retired", value: 167, assessment: "inactive" },
        { key: "targetBodyFatPct", label: "Body Fat", lifecycle: "unconfigured", assessment: "inactive" },
      ],
    },
  } as any;
  const text = formatCoachReportText(report);
  expect(text).toContain("Primary training objective: active — Maximal Strength");
  expect(text).toContain("Active mesocycle objective: active — Muscle Acquisition");
  expect(text).toContain("Body-composition strategy: active — Maintenance");
  expect(text).toContain("Weight: retired (167 lb); historical/inactive, not an active target");
  expect(text).toContain("Body Fat: unconfigured");
  expect(text).not.toContain("Weight: Watch");
});

test("MPS legacy bad-cut warning is retained only for an explicit fat-loss strategy", () => {
  const baseModel = { badCut: true, badCutNote: "Synthetic legacy warning", state: "partial" as const, title: "Legacy" };
  const shared = {
    leanPreservation: { status: "Insufficient Data", confidence: "Low", evidence: { positive: [], negative: [] } },
    comparableStrengthAssessment: { state: "insufficient" },
  } as any;

  const maintenancePresentation = applyCanonicalPreservationPresentation(baseModel, { ...shared, coachingContext: context("Maintenance") });
  expect(maintenancePresentation.badCut).toBe(false);
  expect(maintenancePresentation.structuredStrengthContext).toBeUndefined();
  expect(maintenancePresentation.canonicalPreservationContext).toBe(true);
  expect(applyCanonicalPreservationPresentation(baseModel, { ...shared, coachingContext: context("Muscle Acquisition") }).badCut).toBe(false);
  expect(applyCanonicalPreservationPresentation(baseModel, { ...shared, coachingContext: context(undefined) }).badCut).toBe(false);
  expect(applyCanonicalPreservationPresentation(baseModel, { ...shared, coachingContext: context("Fat Loss") }).badCut).toBe(true);
});

test("Performance Dashboard leaves body-composition quality unscored without canonical context", async ({ page }) => {
  await page.goto("/");
  await resetDexieDb(page);
  await page.goto("/performance");
  await expect(page.getByText("Insufficient Context", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".dashboard-flagship-score")).toHaveText("—");
});
