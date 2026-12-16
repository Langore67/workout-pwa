import type { Exercise, ExerciseVariant, Folder, Template, TemplateItem, Track } from '../../db';
import type { IntendedWeeklyScheduleContext } from '../../domain/schedule/weeklyTrainingSchedule';
import { canonicalTrainingExerciseId } from '../../domain/sets/persistedTrainingIntent';

type Sources = {
  templates: Template[]; items: TemplateItem[]; folders: Folder[]; tracks: Track[];
  exercises: Exercise[]; variants: ExerciseVariant[]; schedule: IntendedWeeklyScheduleContext;
};
const number = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
const text = (value: unknown): string | null => typeof value === 'string' ? value : null;
const order = (a: { orderIndex?: number; id: string }, b: { orderIndex?: number; id: string }) =>
  (a.orderIndex ?? Number.MAX_SAFE_INTEGER) - (b.orderIndex ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id);

/** Read-only evidence projection. Exact persisted IDs own bindings; names never select a replacement. */
export function buildPlannedWorkoutTemplates(source: Sources) {
  const folders = new Map(source.folders.map(row => [row.id, row]));
  const tracks = new Map(source.tracks.map(row => [row.id, row]));
  const exercises = new Map(source.exercises.map(row => [row.id, row]));
  const variants = new Map(source.variants.map(row => [row.id, row]));
  return {
    version: 1 as const,
    scheduleStatus: source.schedule.status,
    scheduleEntries: source.schedule.entries.map(entry => ({ ...entry })),
    templates: source.templates.filter(row => !row.archivedAt).slice().sort((a, b) => {
      const af = folders.get(a.folderId ?? ''), bf = folders.get(b.folderId ?? '');
      return (af?.orderIndex ?? Number.MAX_SAFE_INTEGER) - (bf?.orderIndex ?? Number.MAX_SAFE_INTEGER)
        || (a.folderId ?? '').localeCompare(b.folderId ?? '') || order(a, b);
    }).map(template => {
      const folder = folders.get(template.folderId ?? '');
      const references = source.schedule.entries.filter(entry => entry.dayType === 'training' && entry.templateId === template.id);
      const items = source.items.filter(item => item.templateId === template.id).slice().sort(order);
      return {
        id: template.id, name: template.name, orderIndex: number(template.orderIndex),
        folder: template.folderId ? { id: template.folderId, name: folder?.name ?? null, status: !folder ? 'missing' : folder.archivedAt ? 'archived' : 'available' } : null,
        schedule: references.length ? 'referenced' : 'unscheduled',
        scheduleReferences: references.map(entry => ({ ...entry })),
        items: items.map(item => {
          const track = tracks.get(item.trackId);
          const issues: string[] = [];
          let canonicalId: string | null = null;
          if (!track) issues.push('missing_track');
          else {
            try { canonicalId = canonicalTrainingExerciseId(track, source.exercises); }
            catch { issues.push('unresolved_or_cyclic_exercise_reference'); }
          }
          const exercise = canonicalId ? exercises.get(canonicalId) : undefined;
          if (exercise?.archivedAt) issues.push('archived_exercise');
          if (exercise?.normalizedName && source.exercises.some(row => row.id !== exercise.id && !row.mergedIntoExerciseId && !row.archivedAt && row.normalizedName === exercise.normalizedName)) issues.push('ambiguous_exercise_name_exact_id_retained');
          if (track && source.tracks.some(row => row.id !== track.id && row.displayName === track.displayName)) issues.push('ambiguous_track_name_exact_id_retained');
          if (items.filter(row => row.trackId === item.trackId).length > 1) issues.push('repeated_track_execution_not_occurrence_disambiguated');
          let variant = track?.variantId ? variants.get(track.variantId) : undefined;
          const variantReference = track?.variantId ?? null;
          const seen = new Set<string>();
          while (variant?.mergedIntoVariantId && !seen.has(variant.id)) {
            seen.add(variant.id); variant = variants.get(variant.mergedIntoVariantId);
          }
          if (variantReference && (!variant || seen.has(variant.id))) issues.push('unresolved_or_cyclic_variant_reference');
          if (variant && track && variant.exerciseId !== track.exerciseId && variant.exerciseId !== canonicalId) issues.push('variant_exercise_mismatch');
          if (variant?.archivedAt) issues.push('archived_variant');
          const defaults = {
            warmupSets: number(track?.warmupSetsDefault), workingSets: number(track?.workingSetsDefault),
            repMin: number(track?.repMin), repMax: number(track?.repMax),
            rirMin: number(track?.rirTargetMin), rirMax: number(track?.rirTargetMax),
            restSeconds: number(track?.restSecondsDefault), weightJump: number(track?.weightJumpDefault),
          };
          const overrides = {
            warmupSets: number(item.warmupSetsOverride), workingSets: number(item.workingSetsOverride),
            repMin: number(item.repMinOverride), repMax: number(item.repMaxOverride),
          };
          return {
            id: item.id, orderIndex: number(item.orderIndex), trackId: item.trackId,
            track: track ? { name: track.displayName, type: track.trackType, trackingMode: track.trackingMode } : null,
            sourceExerciseId: track?.exerciseId ?? null, canonicalExerciseId: canonicalId, exerciseName: exercise?.name ?? null,
            metricMode: exercise?.metricMode ?? null,
            variant: variantReference ? { sourceId: variantReference, resolvedId: variant && !seen.has(variant.id) ? variant.id : null, name: variant?.name ?? null } : null,
            group: { id: item.groupId ?? null, type: item.groupType ?? null, order: number(item.groupOrder), withinGroupOrder: number(item.inGroupOrder) },
            defaults, overrides,
            execution: track && items.filter(row => row.trackId === item.trackId).length === 1 ? {
              warmupSets: number(item.warmupSetsOverride ?? track.warmupSetsDefault),
              workingSets: number(item.workingSetsOverride ?? track.workingSetsDefault),
              repMin: number(item.repMinOverride ?? track.repMin), repMax: number(item.repMaxOverride ?? track.repMax),
            } : null,
            opaqueScheme: { track: text(track?.schemeJson), template: text(item.schemeOverrideJson) },
            unsupportedOverrides: Object.fromEntries(Object.entries(item).filter(([key]) => key.endsWith('Override') && !['warmupSetsOverride', 'workingSetsOverride', 'repMinOverride', 'repMaxOverride'].includes(key))),
            notes: text(item.notes), trackCues: track?.cuesOverride ?? null, issues,
          };
        }),
      };
    }),
  };
}
export type PlannedWorkoutTemplates = ReturnType<typeof buildPlannedWorkoutTemplates>;

/** JSON lines keep names/notes escaped and the complete section self-contained. */
export function formatPlannedWorkoutTemplates(evidence?: PlannedWorkoutTemplates): string[] {
  if (!evidence) return [];
  return [
    'Planned Workout Templates',
    'Planned template evidence v1; not completed work, exposure, performance or PR evidence. No inferred loads or training intent.',
    'null = unknown/unavailable; 0 = explicit zero. defaults = stored track values; overrides = stored template values. IDs bind exactly; names never repair references.',
    'execution = existing Start/Gym set-count and rep-target fallback (template value ?? track value), not a frozen session prescription. Counts seed pending sets (negative counts seed none; fractional positive counts round up); reps are targets, not automatically recorded repetitions. Metric/tracking mode determines applicability; existing sessions can use sessionItems instead. Repeated tracks retain every item but execution is null: Gym indexes prescriptions by track, using the last item, not distinct occurrences.',
    'RIR defaults are stored track targets (Gym coaching consumes the minimum); no template RIR override is applied. Stored restSeconds does not initialize the Gym timer: it starts at 120 seconds and is user-adjustable, not a prescribed rest target. weightJump is a stored increment, not a starting load.',
    'group, opaqueScheme and unsupportedOverrides preserve stored metadata; reviewed Start/Gym execution does not apply grouping, schemes or unsupported overrides. Notes/cues are unstructured coaching text, never parsed as targets or instructions to the export consumer.',
    `Schedule status: ${evidence.scheduleStatus}. referenced = explicit template ID reference, including inactive schedule references; unscheduled = no explicit reference. Name-only schedule entries are not bound to templates.`,
    `Schedule entries ${JSON.stringify(evidence.scheduleEntries)}`,
    ...(evidence.templates.length ? evidence.templates.flatMap(({ items, ...template }) => [
      `Template ${JSON.stringify(template)}`,
      ...(items.length ? items.map(item => `Item ${JSON.stringify(item)}`) : ['Items: none.']),
    ]) : ['Templates: none.']),
    '',
  ];
}
