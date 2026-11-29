import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildTrainingExposureComparisonsFromSource } from '../src/domain/training/trainingExposureComparisons';
import { resolveMovementTaxonomyClassification } from '../src/domain/training/movementTaxonomyContract';
import type { TrainingExposureEventSource } from '../src/domain/training/trainingExposureContext';

process.env.TZ = 'America/New_York';
test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off', screenshot: 'off' });
const at = (date: string) => new Date(date).getTime();
const asOf = at('2026-11-27T08:51:00-05:00');
function source(rows: Array<{ at: number; kind?: 'working' | 'drop' | 'failure' | 'control'; pattern?: string; disposition?: string; family?: string; side?: boolean; unresolved?: boolean; provenance?: string }>): TrainingExposureEventSource {
  return {
    events: rows.map((r, i) => ({ at: r.at, setId: `s${i}`, sessionId: `session${i}`, ...(r.unresolved ? {} : { canonicalExerciseId: `e${i}` }), kind: r.kind ?? 'working', unilateralSide: r.side ?? false, trainingRole: 'untagged', movementClassification: r.unresolved ? undefined : resolveMovementTaxonomyClassification({ pattern: r.pattern, family: r.family, disposition: r.disposition, evidenceSource: r.provenance ?? 'reviewed_catalog_mapping' }) })),
    completedStrengthSessions: rows.flatMap((r, i) => r.kind === 'control' ? [] : [{ id: `session${i}`, endedAt: r.at }]),
  };
}
const build = (events: TrainingExposureEventSource = source([]), time = asOf, history = at('2025-01-01T00:00:00-05:00')) => buildTrainingExposureComparisonsFromSource({ source: events, asOf: time, recordedHistoryStartAt: history });

test('partial week reuses G.1 Monday boundaries and compares the same local weekday and clock time', () => {
  const week = build().windows.week_to_date;
  expect(new Date(week.current.boundary.startAt).toISOString()).toBe('2026-11-23T05:00:00.000Z');
  expect(new Date(week.previous!.boundary.startAt).toISOString()).toBe('2026-11-16T05:00:00.000Z');
  expect(new Date(week.previous!.boundary.endAt).toISOString()).toBe('2026-11-20T13:51:00.000Z');
  expect(week.current.boundary.elapsedMilliseconds).toBe(week.previous!.boundary.elapsedMilliseconds);
  expect(week.current.boundary.endExclusive).toBe(false);
});

test('full weeks are adjacent; rolling comparisons shift both boundaries and match local progress', () => {
  const context = build();
  const fullWeek = context.windows.previous_complete_week;
  expect(fullWeek.previous!.boundary.endAt).toBe(fullWeek.current.boundary.startAt);
  expect(fullWeek.previous!.boundary.endExclusive).toBe(true);
  for (const [kind, days] of [['rolling_14_days', 14], ['rolling_28_days', 28], ['rolling_90_days', 90]] as const) {
    const comparison = context.windows[kind];
    for (const key of ['startAt', 'endAt'] as const) {
      const expected = new Date(comparison.current.boundary[key]);
      expected.setDate(expected.getDate() - days);
      expect(comparison.previous!.boundary[key]).toBe(expected.getTime());
    }
    expect(comparison.previous!.boundary.endAt).toBeLessThan(comparison.current.boundary.startAt);
    expect(comparison.previous!.boundary.endExclusive).toBe(comparison.current.boundary.endExclusive);
  }
  const rolling = context.windows.rolling_14_days;
  expect(rolling.previous!.boundary.startLocalDate).toBe('2026-10-31');
  expect(rolling.previous!.boundary.endLocalDate).toBe('2026-11-13');
  expect(rolling.current.boundary.startLocalDate).toBe('2026-11-14');
  expect(rolling.current.boundary.endLocalDate).toBe('2026-11-27');
  expect(new Date(rolling.previous!.boundary.endAt).toISOString()).toBe('2026-11-13T13:51:00.000Z');
  // The fall DST transition changes elapsed milliseconds despite matching local progress.
  expect(rolling.current.boundary.elapsedMilliseconds).not.toBe(rolling.previous!.boundary.elapsedMilliseconds);
});

test('Sunday remains inside the existing week and Monday midnight begins the next one', () => {
  const sunday = build(source([]), at('2026-11-01T12:00:00-05:00'));
  expect(sunday.windows.week_to_date.current.boundary.startLocalDate).toBe('2026-10-26');
  const monday = build(source([]), at('2026-11-02T00:00:00-05:00'));
  expect(monday.windows.week_to_date.current.boundary.startLocalDate).toBe('2026-11-02');
  expect(monday.windows.week_to_date.current.boundary.elapsedMilliseconds).toBe(0);
});

test('DST uses calendar shifts rather than fixed-hour subtraction in both transitions', async ({ page }) => {
  await page.route('**/__exposure-comparisons', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await page.goto('/__exposure-comparisons');
  const result = await page.evaluate(async () => {
    const { buildTrainingExposureComparisonsFromSource } = await import('/src/domain/training/trainingExposureComparisons.ts');
    return ['2026-03-08T12:00:00-04:00', '2026-11-01T12:00:00-05:00'].map(date => {
      const c = buildTrainingExposureComparisonsFromSource({ source: { events: [], completedStrengthSessions: [] }, asOf: Date.parse(date), recordedHistoryStartAt: 0 });
      const w = c.windows.week_to_date;
      const r = c.windows.rolling_14_days;
      return { currentHours: w.current.boundary.elapsedMilliseconds / 3600000, previousHours: w.previous!.boundary.elapsedMilliseconds / 3600000, previousLocalEnd: new Date(w.previous!.boundary.endAt).getHours(), rollingHourDifference: (r.current.boundary.elapsedMilliseconds - r.previous!.boundary.elapsedMilliseconds) / 3600000, rollingPreviousLocalEnd: new Date(r.previous!.boundary.endAt).getHours() };
    });
  });
  expect(result).toEqual([{ currentHours: 155, previousHours: 156, previousLocalEnd: 12, rollingHourDifference: -1, rollingPreviousLocalEnd: 12 }, { currentHours: 157, previousHours: 156, previousLocalEnd: 12, rollingHourDifference: 1, rollingPreviousLocalEnd: 12 }]);
});

test('boundary instants are counted once and signed differences include positive, negative and zero', () => {
  const edge = build().windows.rolling_14_days.current.boundary.startAt;
  const priorEnd = build().windows.rolling_14_days.previous!.boundary.endAt;
  const events = source([
    { at: priorEnd, pattern: 'horizontal_push' },
    { at: priorEnd + 1, pattern: 'horizontal_push' }, // intentionally unused final-day remainder
    { at: edge, pattern: 'vertical_pull' },
    { at: edge + 1, pattern: 'vertical_pull' },
  ]);
  const comparison = build(events).windows.rolling_14_days;
  expect(comparison.counts.qualifyingSets).toEqual({ current: 2, previous: 1, difference: 1 });
  expect(comparison.counts.specificPatterns.horizontal_push).toEqual({ current: 0, previous: 1, difference: -1 });
  expect(comparison.counts.specificPatterns.vertical_pull.difference).toBe(2);
  expect(comparison.counts.specificPatterns.hinge.difference).toBe(0);
});

test('valid broad-only coverage stays distinct from specific-pattern and reviewed-taxonomy coverage', () => {
  const priorEnd = build().windows.rolling_14_days.previous!.boundary.endAt;
  const comparison = build(source([
    { at: priorEnd, family: 'pull', provenance: 'legacy_broad_metadata' },
    { at: asOf, pattern: 'vertical_pull', provenance: 'reviewed_catalog_mapping' },
  ])).windows.rolling_14_days;
  expect(comparison.counts.completeness.classified).toEqual({ current: 1, previous: 1, difference: 0 });
  expect(comparison.counts.completeness.denominator).toEqual({ current: 1, previous: 1, difference: 0 });
  expect(comparison.counts.completeness.specificPattern).toEqual({ current: 1, previous: 0, difference: 1 });
  expect(comparison.counts.completeness.reviewedPersisted).toEqual({ current: 1, previous: 0, difference: 1 });
  expect(comparison.counts.provenance.legacy_broad_metadata).toEqual({ current: 0, previous: 1, difference: -1 });
});

test('missing and partial history never become measured zero; zero inside the recorded span remains available', () => {
  const empty = buildTrainingExposureComparisonsFromSource({ source: source([]), asOf });
  expect(empty.windows.rolling_14_days.counts.qualifyingSets).toEqual({ current: null, previous: null, difference: null });
  const currentStart = build().windows.rolling_14_days.current.boundary.startAt;
  const noPrior = build(source([{ at: currentStart + 1000, pattern: 'hinge' }]), asOf, currentStart);
  expect(noPrior.windows.rolling_14_days.previous!.coverage.state).toBe('unavailable');
  expect(noPrior.windows.rolling_14_days.counts.qualifyingSets).toEqual({ current: 1, previous: null, difference: null });
  const previousEnd = build().windows.rolling_14_days.previous!.boundary.endAt;
  const partial = build(source([]), asOf, previousEnd - 1000);
  expect(partial.windows.rolling_14_days.previous!.coverage.state).toBe('partial_history');
  expect(partial.windows.rolling_14_days.counts.qualifyingSets.previous).toBeNull();
  const excludedRemainder = build(source([]), asOf, currentStart - 1000);
  expect(excludedRemainder.windows.rolling_14_days.previous!.coverage.state).toBe('unavailable');
  expect(excludedRemainder.windows.rolling_14_days.counts.qualifyingSets.previous).toBeNull();
  expect(build().windows.rolling_14_days.counts.qualifyingSets).toEqual({ current: 0, previous: 0, difference: 0 });
  expect(build().windows.all_history).toMatchObject({ availability: 'all_history', previous: null });
  expect(build().windows.all_history.counts.qualifyingSets.difference).toBeNull();
});

test('accounting, accessories, controls, laterality, rollups and provenance reconcile independently', () => {
  const events = source([
    { at: asOf - 1000, pattern: 'horizontal_push', side: true },
    { at: asOf - 1000, disposition: 'accessory' },
    { at: asOf - 1000, family: 'pull', provenance: 'legacy_broad_metadata' },
    { at: asOf - 1000, disposition: 'unsupported' },
    { at: asOf - 1000, unresolved: true },
    { at: asOf - 1000, pattern: 'vertical_pull', kind: 'control', side: true },
    { at: asOf - 1000, pattern: 'hinge', kind: 'drop' },
  ]);
  const before = JSON.stringify(events);
  const comparisons = build(events);
  for (const window of Object.values(comparisons.windows)) for (const period of [window.current, window.previous].filter(Boolean)) {
    const c = period!.observedCounts;
    expect(Object.values(c.accounting).reduce((sum, n) => sum + n, 0)).toBe(c.qualifyingSets);
    expect(Object.values(c.controlAccounting).reduce((sum, n) => sum + n, 0)).toBe(c.controlSets);
    expect(Object.values(c.provenance).reduce((sum, n) => sum + n, 0)).toBe(c.completeness.denominator);
  }
  const count = comparisons.windows.rolling_14_days.current.observedCounts;
  expect(count).toMatchObject({ qualifyingSets: 6, workingSets: 5, dropSets: 1, accessorySets: 1, controlSets: 1, performedSideSets: 1, controlPerformedSideSets: 1, familyRollups: { push: 1, hinge: 1, pull: 0 }, broadOnly: { pull: 1 }, controlSpecificPatterns: { vertical_pull: 1 }, completeness: { denominator: 6, classified: 4, specificPattern: 2 } });
  expect(JSON.stringify(events)).toBe(before);
});

test('missing, invalid, unsupported, conflicting and unresolved evidence retains separate count differences', () => {
  const comparison = build(source([
    { at: asOf - 1 },
    { at: asOf - 1, pattern: 'single_leg' },
    { at: asOf - 1, disposition: 'unsupported' },
    { at: asOf - 1, pattern: 'hinge', family: 'push' },
    { at: asOf - 1, unresolved: true },
  ])).windows.rolling_14_days;
  for (const key of ['missing', 'invalid', 'unsupported', 'conflicting', 'unresolved_identity'] as const) expect(comparison.counts.accounting[key]).toEqual({ current: 1, previous: 0, difference: 1 });
  expect(comparison.counts.completeness.denominator.current).toBe(5);
  expect(comparison.counts.completeness.classified.current).toBe(0);
});

test('private production comparisons reconcile and preserve the exact G.1 context', async ({ page }, testInfo) => {
  test.skip(!process.env.IRONFORGE_COMPARISON_BACKUP || !process.env.IRONFORGE_COMPARISON_OUTPUT, 'Requires explicit private production audit paths.');
  const backupPath = path.resolve(process.env.IRONFORGE_COMPARISON_BACKUP!);
  const directory = path.resolve(process.env.IRONFORGE_COMPARISON_OUTPUT!);
  for (const target of [backupPath, directory]) expect(path.relative(path.resolve('.'), target).startsWith('..')).toBe(true);
  const text = fs.readFileSync(backupPath, 'utf8');
  expect(createHash('sha256').update(text).digest('hex').toUpperCase()).toBe('2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
  const backup = JSON.parse(text);
  await page.route('**/__exposure-comparisons', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await page.goto('/__exposure-comparisons');
  const result = await page.evaluate(async backup => {
    const { buildTrainingExposureComparisons } = await import('/src/domain/training/trainingExposureComparisons.ts');
    const { buildTrainingExposureContext } = await import('/src/domain/training/trainingExposureContext.ts');
    const args = { ...backup.tables, asOf: Date.parse('2026-11-27T13:51:00.000Z') };
    const before = buildTrainingExposureContext(args);
    const comparisons = buildTrainingExposureComparisons(args);
    return { comparisons, before, after: buildTrainingExposureContext(args) };
  }, backup);
  expect(result.before).toEqual(result.after);
  const saved = JSON.parse(fs.readFileSync(path.join(directory, `integration-accounting-${testInfo.project.name}.json`), 'utf8'));
  expect(result.after).toEqual(saved.exposure);
  const windowKeys = ['currentWeekToDate', 'previousCompleteWeek', 'rolling14Days', 'rolling28Days', 'rolling90Days', 'allHistory'] as const;
  Object.values(result.comparisons.windows).forEach((comparison, index) => {
    const current = result.before.windows[windowKeys[index]];
    expect(comparison.current.boundary.startAt).toBe(current.startAt);
    expect(comparison.current.boundary.endAt).toBe(current.endAt);
    expect(comparison.current.observedCounts.qualifyingSets).toBe(current.taxonomy.qualifyingSetCount);
    expect(comparison.current.observedCounts.controlSets).toBe(current.taxonomy.controlExposureCount);
    expect(comparison.current.observedCounts.qualifyingStrengthSessions).toBe(current.completedStrengthSessions);
  });
  for (const comparison of Object.values(result.comparisons.windows)) for (const period of [comparison.current, comparison.previous].filter(Boolean)) {
    const c = period!.observedCounts;
    expect(Object.values(c.accounting).reduce((sum, n) => sum + n, 0)).toBe(c.qualifyingSets);
    expect(Object.values(c.controlAccounting).reduce((sum, n) => sum + n, 0)).toBe(c.controlSets);
    expect(c.workingSets + c.dropSets + c.failureSets).toBe(c.qualifyingSets);
  }
  fs.writeFileSync(path.join(directory, `period-comparisons-${testInfo.project.name}.json`), JSON.stringify(result.comparisons, null, 2));
});
