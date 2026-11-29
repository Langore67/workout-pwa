import { test, expect } from '@playwright/test';
import { buildCoachReport, hasCoachReportDashboardContent } from '../src/lib/coachReport/buildCoachReport';
import { buildCoachStateFromExportMetrics } from '../src/lib/coachState/buildCoachState';
import { buildTrainingExposureContext } from '../src/domain/training/trainingExposureContext';
import { buildCoachProgrammingContext } from '../src/lib/coachExport/programmingContext';
import { formatCoachReportText } from '../src/lib/coachReport/formatCoachReportText';

function metrics(overrides: any = {}): any {
  return { generatedAt: 1795787460000, currentPhase: 'cut', bodyComp: { weight: {}, waist: {}, bodyFatPct: {}, leanMass: {} },
    strengthSignal: {}, anchorLifts: [], currentMovementFocus: [], exerciseVocabulary: [],
    trainingSignals: { movementQuality: [], stimulusCoverage: [], fatigueReadiness: [], nextWorkoutFocus: [], discussWithGaz: [] },
    patternSummary: { movementQuality: [], stimulus: [], fatigue: [], constraints: [], progression: [] },
    nextWorkoutFocus: { progressionGuardrails: [], executionPriorities: [], adjustmentTriggers: [] },
    readinessNotes: [], dataNotes: [], hydration: { confidenceLabel: 'High' }, exportConfidence: { label: 'Low', score: 0 }, ...overrides };
}

for (const [label, details] of Object.entries({
  active: { movementStatus: 'current', benchmarkStatus: 'recent', recency: 'recent' },
  inactive: { movementStatus: 'inactive', benchmarkStatus: 'historical', recency: 'historical' },
  stale: { movementStatus: 'inactive', benchmarkStatus: 'stale', recency: 'stale', isStale: true },
  substitute: { movementStatus: 'inactive', benchmarkStatus: 'stale', recency: 'stale', relationship: 'same_family_different_exercise',
    latestFamilyMovement: { exerciseName: 'Romanian Deadlift', ageDays: 1, performedAt: 1795701060000 } },
  missingBenchmark: { movementStatus: 'unknown', benchmarkStatus: 'missing_date', status: 'missing_date' },
  partial: {},
})) {
  test(`anchor selection and older-input detail fallback use factual evidence: ${label}`, () => {
    const m = metrics({ anchorLifts: [{ pattern: 'hinge', movementFamily: 'hinge', exerciseName: 'Trap Bar Deadlift', ...details }] });
    const before = structuredClone(m);
    const state = buildCoachStateFromExportMetrics(m);
    const report = buildCoachReport({ metrics: m, coachState: state });
    expect(report.performance?.anchor?.label).toBe('Anchor');
    expect(report.performance?.anchor?.familyLabel).toBe('Hinge');
    expect(report.performance?.anchor?.performanceBenchmarkText).toContain('Trap Bar Deadlift');
    expect(report.exportOnly?.strengthSignalDetails?.blocks?.[0].heading).toBe('Performance Anchors');
    const canonical = { ...m, trainingExposure: buildTrainingExposureContext({ sessions: [], sets: [], tracks: [], exercises: [], asOf: m.generatedAt }) };
    const exposureOnly = buildCoachReport({ metrics: canonical, coachState: buildCoachStateFromExportMetrics(canonical) });
    expect(exposureOnly.exportOnly?.strengthSignalDetails?.blocks).toEqual(report.exportOnly?.strengthSignalDetails?.blocks);
    canonical.programmingContext = buildCoachProgrammingContext({ metrics: canonical, sessions: [], sets: [], tracks: [], exercises: [], asOf: m.generatedAt });
    const modern = buildCoachReport({ metrics: canonical, coachState: buildCoachStateFromExportMetrics(canonical) });
    expect(modern.performance?.anchor).toEqual(report.performance?.anchor);
    expect(modern.exportOnly?.strengthSignalDetails?.blocks).toBeUndefined();
    expect(m).toEqual(before);
    expect(report).not.toHaveProperty('weeklyVolume');
    expect(report.exportOnly).not.toHaveProperty('movementCoverage');
    expect(report.exportOnly).not.toHaveProperty('movementIntelligence');
    if (label === 'substitute') expect(formatCoachReportText(modern)).toContain('Romanian Deadlift');
  });
}

test('absent anchors remain absent with empty and partial report evidence', () => {
  for (const extra of [{}, { trainingExposure: { windows: {} } }]) {
    const m = metrics(extra), r = buildCoachReport({ metrics: m, coachState: buildCoachStateFromExportMetrics(m) });
    expect(r.performance?.anchor).toBeUndefined();
    expect(r.exportOnly?.strengthSignalDetails?.blocks).toBeUndefined();
  }
});

test('source availability is factual for strength, controls, cardio, body, partial and empty history', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async m => {
    const { hasCoachDashboardSourceData } = await import('/src/pages/StartPage.tsx');
    const { hasCoachReportDashboardContent } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const exposure = (sessions: number, qualifying: number, controls: number) => ({ windows: { rolling14Days: {
      completedStrengthSessions: sessions, taxonomy: { qualifyingSetCount: qualifying, controlExposureCount: controls } } } });
    const check = (metrics: any, report: any) => [hasCoachDashboardSourceData(metrics), hasCoachReportDashboardContent(report)];
    const cases: Record<string, any> = {};
    for (const [name, counts] of Object.entries({ sessions: [1, 0, 0], sets: [0, 1, 0], controls: [0, 0, 1], partial: [1, 1, 0] })) {
      const trainingExposure = exposure(...counts as [number, number, number]);
      cases[name] = check({ ...m, trainingExposure }, { trainingExposure });
    }
    cases.cardio = check({ ...m, cardioSummary: { normalizedWalks: [{}] } }, { cardio: { isEmpty: false, rows: [{ text: 'Recorded cardio' }] } });
    cases.body = check({ ...m, bodyComp: { ...m.bodyComp, weight: { latest: 173 } } }, { body: { values: [{ label: 'Weight', value: '173 lb' }] } });
    cases.empty = check(m, {});
    cases.legacyOnly = check({ ...m, weeklyVolume: { rollups: [{}] }, movementCoverage: { entries: [{}] } }, { weeklyVolume: { rows: [{}] } });
    return cases;
  }, metrics());
  for (const key of ['sessions', 'sets', 'controls', 'partial', 'cardio', 'body']) expect(result[key], key).toEqual([true, true]);
  expect(result.empty).toEqual([false, false]); expect(result.legacyOnly).toEqual([false, false]);
  expect(hasCoachReportDashboardContent(null)).toBe(false);
});
