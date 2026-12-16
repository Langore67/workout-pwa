import { expect, test } from '@playwright/test';
import { buildPlannedWorkoutTemplates, formatPlannedWorkoutTemplates } from '../src/lib/coachExport/plannedWorkoutTemplates';
import { resetDexieDb } from './helpers/dbSeed';

function fixture(): any {
  return {
    templates: [{ id: 'unscheduled', name: 'Independent', folderId: 'later', orderIndex: 0 }, { id: 'scheduled', name: 'Legacy', folderId: 'first' }, { id: 'archived', name: 'Hidden', archivedAt: 1 }, { id: 'empty', name: 'Empty', folderId: 'missing' }],
    folders: [{ id: 'later', name: 'Later', orderIndex: 2 }, { id: 'first', name: 'First', orderIndex: 0, archivedAt: 1 }],
    exercises: [{ id: 'old', name: 'Old', normalizedName: 'old', mergedIntoExerciseId: 'canonical', metricMode: 'reps' }, { id: 'canonical', name: 'Example', normalizedName: 'example', metricMode: 'reps' }],
    variants: [{ id: 'variant', exerciseId: 'old', name: 'Neutral grip' }],
    tracks: [{ id: 'track', exerciseId: 'old', variantId: 'variant', displayName: 'Example track', trackType: 'strength', trackingMode: 'weightedReps', warmupSetsDefault: 2, workingSetsDefault: 3, repMin: 5, repMax: 8, rirTargetMin: 0, restSecondsDefault: 180, weightJumpDefault: 0, schemeJson: '{"load":100}' }],
    items: [{ id: 'second', templateId: 'scheduled', trackId: 'track', orderIndex: 1, workingSetsOverride: 0, repMinOverride: 0, notes: 'Optional | "quoted"\nDo not infer 50 lb', groupId: 'g', groupType: 'superset', groupOrder: 0, inGroupOrder: 1, schemeOverrideJson: '{"rir":4}' }, { id: 'first', templateId: 'scheduled', trackId: 'missing', orderIndex: 0 }, { id: 'other', templateId: 'unscheduled', trackId: 'track', orderIndex: 0, workingSetsOverride: 5 }],
    schedule: { status: 'active', entries: [{ dayOfWeek: 1, dayName: 'Monday', dayType: 'training', templateId: 'scheduled', sessionName: 'Legacy' }], limitations: [] },
  };
}

test('all active templates, folder/order/group/variant context, defaults and zero overrides survive without mutation', () => {
  const source = fixture(), before = JSON.stringify(source);
  const result = buildPlannedWorkoutTemplates(source);
  expect(result.templates.map(row => row.id)).toEqual(['scheduled', 'unscheduled', 'empty']);
  const scheduled = result.templates[0];
  expect(scheduled.folder).toMatchObject({ status: 'archived', name: 'First' });
  expect(scheduled.schedule).toBe('referenced');
  expect(result.templates[1].schedule).toBe('unscheduled');
  expect(result.templates[2].folder?.status).toBe('missing');
  expect(result.templates[2].items).toEqual([]);
  expect(scheduled.items.map(row => row.id)).toEqual(['first', 'second']);
  const item = scheduled.items[1];
  expect(item).toMatchObject({ trackId: 'track', sourceExerciseId: 'old', canonicalExerciseId: 'canonical', variant: { resolvedId: 'variant', name: 'Neutral grip' }, group: { id: 'g', type: 'superset', order: 0, withinGroupOrder: 1 } });
  expect(item.defaults).toMatchObject({ workingSets: 3, rirMin: 0, rirMax: null, restSeconds: 180, weightJump: 0 });
  expect(item.overrides).toMatchObject({ warmupSets: null, workingSets: 0, repMin: 0, repMax: null, rirMin: null, restSeconds: null, startingLoad: null });
  expect(item.execution).toMatchObject({ warmupSets: 2, workingSets: 0, repMin: 0, repMax: 8, restSeconds: 180 });
  expect(item.resolvedPrescription.workingSets).toEqual({ status: 'value', value: 0, source: 'template_override' });
  expect(item.resolvedPrescription.rirMin).toEqual({ status: 'value', value: 0, source: 'track_default' });
  expect(item.resolvedPrescription.rirMax).toEqual({ status: 'unspecified', source: 'none' });
  expect(result.templates[1].items[0].execution?.workingSets).toBe(5);
  expect(item.opaqueScheme).toEqual({ track: '{"load":100}', template: '{"rir":4}' });
  const output = formatPlannedWorkoutTemplates(result).join('\n');
  const decoded = output.split('\n').filter(line => line.startsWith('Item ')).map(line => JSON.parse(line.slice(5)));
  expect(decoded[1].notes).toBe(source.items[0].notes);
  expect(output).toContain('120-second behavior default');
  expect(output).toContain('not completed work');
  expect(JSON.stringify(source)).toBe(before);
  expect(buildPlannedWorkoutTemplates(JSON.parse(before))).toEqual(result);
});

test('missing IDs, cycles, duplicate names, variant conflicts and repeated track items never guess bindings', () => {
  const source = fixture();
  source.exercises.push({ id: 'duplicate', name: 'Example', normalizedName: 'example' }, { id: 'cycle', mergedIntoExerciseId: 'cycle' });
  source.tracks.push({ id: 'other-track', displayName: 'Example track', exerciseId: 'cycle' });
  source.variants[0].exerciseId = 'wrong-owner';
  source.items.push({ id: 'repeat', templateId: 'scheduled', trackId: 'track', orderIndex: 2 }, { id: 'cycle-item', templateId: 'scheduled', trackId: 'other-track', orderIndex: 3 });
  const items = buildPlannedWorkoutTemplates(source).templates[0].items;
  expect(items[0]).toMatchObject({ trackId: 'missing', execution: null, canonicalExerciseId: null, issues: ['missing_track'] });
  expect(items[1].issues).toEqual(expect.arrayContaining(['ambiguous_exercise_name_exact_id_retained', 'ambiguous_track_name_exact_id_retained', 'variant_exercise_mismatch']));
  expect(items[1].execution).toMatchObject({ workingSets: 0, repMin: 0 });
  expect(items[2].id).toBe('repeat');
  expect(items[2].execution).toMatchObject({ workingSets: 3, repMin: 5 });
  expect(items[3].canonicalExerciseId).toBeNull();
  expect(items[3].issues).toContain('unresolved_or_cyclic_exercise_reference');
  source.tracks[0].variantId = 'absent';
  expect(buildPlannedWorkoutTemplates(source).templates[0].items[1].issues).toContain('unresolved_or_cyclic_variant_reference');
  source.items[0].restSecondsOverride = 15;
  const unsupported = buildPlannedWorkoutTemplates(source).templates[0].items[1];
  expect(unsupported.unsupportedOverrides).toEqual({});
  expect(unsupported.resolvedPrescription.restSeconds).toEqual({ status: 'value', value: 15, source: 'template_override' });
  expect(unsupported.defaults.restSeconds).toBe(180);
});

test('empty database, inactive schedule and name-only assignments stay explicit', () => {
  const source = fixture();
  source.schedule.status = 'inactive';
  source.schedule.entries.push({ dayOfWeek: 2, dayType: 'training', sessionName: 'Independent' });
  expect(buildPlannedWorkoutTemplates(source).templates[1].schedule).toBe('unscheduled');
  source.templates = [];
  const result = buildPlannedWorkoutTemplates(source);
  expect(formatPlannedWorkoutTemplates(result).join('\n')).toContain('Templates: none.');
  expect(result.scheduleStatus).toBe('inactive');
  expect(formatPlannedWorkoutTemplates(undefined)).toEqual([]);
  expect(buildPlannedWorkoutTemplates({ templates: [], items: [], tracks: [], exercises: [], variants: [], folders: [], schedule: { status: 'unconfigured', entries: [], trainingDays: 0, limitations: [] } }).templates).toEqual([]);
});

test('metrics/report/export are read-only, preserve historical sections and never turn plans into completed evidence', async ({ page }) => {
  await resetDexieDb(page);
  // Leave the mounted app before installing write guards: initialization and
  // comparison-cache writes belong to existing UI behavior, not export generation.
  await page.route('**/__planned-export-test', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await page.goto('/__planned-export-test');
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const { formatCoachExportText } = await import('/src/lib/coachExport/formatCoachExportText.ts');
    const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
    const { withCoachStateComparison } = await import('/src/lib/coachState/coachExplainability.ts');
    // Exercise the missing-default path, rather than relying on app initialization.
    await db.app_meta.clear();
    const { formatCoachReportText } = await import('/src/lib/coachReport/formatCoachReportText.ts');
    await db.templates.add({ id: 'synthetic', name: 'Synthetic independent workout', createdAt: 1 });
    await db.templateItems.add({ id: 'synthetic-item', templateId: 'synthetic', trackId: 'missing', orderIndex: 0, createdAt: 1 });
    const snapshot = async () => JSON.stringify(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()])));
    const before = await snapshot();
    let writes = 0;
    const hooks = db.tables.flatMap(table => (['creating', 'updating', 'deleting'] as const).map(event => {
      const hook = () => { writes++; throw new Error(`Export attempted a write: ${table.name}/${event}`); };
      table.hook(event, hook); return () => table.hook(event).unsubscribe(hook);
    }));
    try {
      const metrics = await buildCoachExportMetrics();
      const state = withCoachStateComparison(buildCoachStateFromExportMetrics(metrics));
      const report = buildCoachReport({ metrics, coachState: state, generatedAt: metrics.generatedAt });
      const output = formatCoachExportText(metrics);
      const without = { ...metrics, plannedWorkoutTemplates: undefined };
      const historical = formatCoachExportText(without);
      const stripped = output.replace(/Planned Workout Templates\n[\s\S]*?\n\n/, '');
      return { writes, same: before === await snapshot(), output, historicalUnchanged: stripped === historical,
        reportParity: formatCoachReportText(report, { bodyHeadingOverride: 'Body Composition — Coach Trend Values' }) === output,
        stateParity: JSON.stringify(state.plannedWorkoutTemplates) === JSON.stringify(metrics.plannedWorkoutTemplates),
        evidenceSame: JSON.stringify(state.trainingExposureEvidence) === JSON.stringify(buildCoachStateFromExportMetrics(without).trainingExposureEvidence) };
    } finally { hooks.forEach(unsubscribe => unsubscribe()); }
  });
  expect(result.writes).toBe(0);
  expect(result.same).toBe(true);
  expect(result.historicalUnchanged).toBe(true);
  expect(result.reportParity).toBe(true);
  expect(result.stateParity).toBe(true);
  expect(result.evidenceSame).toBe(true);
  expect(result.output).toContain('Synthetic independent workout');
});

test('Progress clipboard, Start handoff and Advanced preview share the exact planned section', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as any).__copied = text; } } }));
  await resetDexieDb(page);
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    await db.templates.add({ id: 'clipboard-template', name: 'Synthetic clipboard workout', createdAt: 1 });
  });
  await page.goto('/progress');
  await page.getByRole('button', { name: 'Copy Coach Export', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied ?? '')).toContain('Synthetic clipboard workout');
  const progress = await page.evaluate(() => (window as any).__copied as string);
  await page.goto('/');
  const card = page.getByTestId('gym-coach-handoff');
  await expect(card.getByRole('button', { name: 'Copy Gym Coach Handoff' })).toBeEnabled({ timeout: 20000 });
  await card.getByRole('button', { name: 'Advanced / Preview' }).click();
  const preview = await card.getByLabel('Gym Coach Handoff preview').inputValue();
  await card.getByRole('button', { name: 'Copy Gym Coach Handoff' }).click();
  expect((await page.evaluate(() => (window as any).__copied)).replace(/\r\n/g, '\n')).toBe(preview.replace(/\r\n/g, '\n'));
  const section = (value: string) => value.match(/Planned Workout Templates\n[\s\S]*?\n\n/)?.[0];
  expect(section(progress)).toBeTruthy();
  expect(section(progress)).toBe(section(preview));
  expect(preview.match(/Planned Workout Templates/g)).toHaveLength(1);
});
