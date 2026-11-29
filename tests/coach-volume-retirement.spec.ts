import { test, expect } from '@playwright/test';
import { buildCoachReport, hasCoachReportDashboardContent } from '../src/lib/coachReport/buildCoachReport';
import { buildCoachStateFromExportMetrics } from '../src/lib/coachState/buildCoachState';
import { buildCoachDashboardModel } from '../src/lib/coachDashboard/buildCoachDashboardModel';
import { formatCoachReportText } from '../src/lib/coachReport/formatCoachReportText';

export const reviewHtml = '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="review"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/tests/fixtures/coachVolumeRetirementHarness.tsx"></script></body></html>';

function metrics(volume?: any): any {
  return { generatedAt: 1795787460000, currentPhase: 'cut', bodyComp: { weight: {}, waist: {}, bodyFatPct: {}, leanMass: {} }, strengthSignal: {}, anchorLifts: [], currentMovementFocus: [], exerciseVocabulary: [], trainingSignals: { movementQuality: [], stimulusCoverage: [], fatigueReadiness: [], nextWorkoutFocus: [], discussWithGaz: [] }, patternSummary: { movementQuality: [], stimulus: [], fatigue: [], constraints: [], progression: [] }, nextWorkoutFocus: { progressionGuardrails: [], executionPriorities: [], adjustmentTriggers: [] }, readinessNotes: [], dataNotes: [], weeklyVolume: volume };
}
function report(m: any) {
  const input = { hydration: { confidenceLabel: 'High' }, exportConfidence: { label: 'Low', score: 0 }, ...m };
  if (input.coachIntelligence) input.coachIntelligence = { narrative: [], ...input.coachIntelligence };
  return buildCoachReport({ metrics: input, coachState: buildCoachStateFromExportMetrics(input) });
}

for (const id of ['push_pull', 'pressing_scapular', 'quad_posterior_chain', 'glute_max_med_min', 'arms', 'core_carry']) {
  test(`${id}: all legacy judgments and extreme ratios are inert`, () => {
    for (const status of ['solid', 'watch', 'intervene', 'not_enough_data']) {
      const m = metrics({ status, groups: [{ bucket: 'quads', primeCredit: 50, supportCredit: 30, exposureCount: 10 }], balances: [{ id, status, statusLabel: 'Strong Bias', ratio: 100, leftValue: 100, rightValue: 1, action: 'Add more sets.' }] });
      const before = structuredClone(m), r = report(m);
      expect(r.programming).toEqual(report(metrics()).programming);
      expect(r.coachingActions?.actions).toEqual([]);
      expect(r.weeklyVolume).toBeUndefined();
      expect(buildCoachDashboardModel(r).weeklyVolume).toEqual({ rows: [], balanceRows: [] });
      expect(formatCoachReportText(r)).not.toMatch(/Rolling 7-Day Volume|Strong Bias|Add more sets|below target|on target/);
      expect(m).toEqual(before);
    }
  });
}

test('independent recovery, comparable decline and goals retain their ranking', () => {
  const m = { ...metrics({ balances: [] }), comparableStrengthAssessment: { state: 'declining' }, leanPreservation: { status: 'Watch', confidence: 'Moderate', evidence: { positive: [], negative: [] }, rawMetrics: {} }, goalProgress: { status: 'Watch', read: 'Explicit goal trajectory evidence.', rows: [] }, coachIntelligence: { overallStatus: 'Intervene', confidence: 'high', recommendations: [] } };
  const r = report(m);
  expect(r.programming?.priorities.map(p => p.title)).toEqual(['Recovery & Performance Preservation', 'Goal Trajectory']);
  expect(r.coachingActions?.actions.map(a => a.title)).toEqual(['Recovery & Performance Preservation', 'Goal Trajectory']);
});

test('older, empty and partial compatibility payloads cannot establish volume adequacy', () => {
  for (const volume of [undefined, {}, { balances: [] }, { status: 'solid', summary: 'On target.' }]) {
    const r = report(metrics(volume));
    expect(r.weeklyVolume).toBeUndefined();
    expect(r.programming?.priorities).toEqual([]);
    expect(buildCoachDashboardModel(r).programming.emptyState).toBe('No current coaching priorities identified.');
    expect(buildCoachDashboardModel(r).actions).toBeUndefined();
  }
  const legacy: any = { snapshot: {}, weeklyVolume: { title: 'Rolling 7-Day Volume', rows: [{ text: 'On target.' }] } };
  expect(formatCoachReportText(legacy)).not.toContain('On target.');
  expect(hasCoachReportDashboardContent(legacy)).toBe(false);
});

test('canonical exposure sustains source availability without legacy credits', async ({ page }) => {
  await page.route('**/__volume-review', route => route.fulfill({ contentType: 'text/html', body: reviewHtml }));
  await page.goto('/__volume-review');
  const result = await page.evaluate(async m => {
    const { hasCoachDashboardSourceData } = await import('/src/pages/StartPage.tsx');
    const { hasCoachReportDashboardContent } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const check = (sessions: number, qualifying: number, controls: number) => {
      const trainingExposure: any = { windows: { rolling14Days: { completedStrengthSessions: sessions, taxonomy: { qualifyingSetCount: qualifying, controlExposureCount: controls } } } };
      return [hasCoachDashboardSourceData({ ...m, trainingExposure } as any), hasCoachReportDashboardContent({ trainingExposure } as any)];
    };
    return { sessions: check(1, 0, 0), sets: check(0, 1, 0), controls: check(0, 0, 1), empty: check(0, 0, 0), missing: hasCoachDashboardSourceData(m), legacy: hasCoachDashboardSourceData({ ...m, weeklyVolume: { rollups: [{}] } } as any) };
  }, metrics());
  expect(result).toEqual({ sessions: [true, true], sets: [true, true], controls: [true, true], empty: [false, false], missing: false, legacy: false });
});

test('actual Start dashboard keeps Training Exposure and omits the retired volume card', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/');
  await page.waitForFunction(() => !!(window as any).__db);
  await page.evaluate(async () => {
    const db = (window as any).__db, now = Date.now();
    await db.bodyMetrics.put({ id: 'volume-retirement-body', measuredAt: now, takenAt: now, createdAt: now, weightLb: 180 });
  });
  await page.reload();
  await expect(page.getByTestId('coach-dashboard-snapshot')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('coach-dashboard-training-exposure')).toBeVisible();
  await expect(page.getByTestId('coach-dashboard-volume')).toHaveCount(0);
  await expect(page.getByText('Rolling 7-Day Volume', { exact: true })).toHaveCount(0);
});
