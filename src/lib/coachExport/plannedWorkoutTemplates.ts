import type { Exercise, ExerciseVariant, Folder, Template, TemplateItem, Track } from '../../db';
import type { IntendedWeeklyScheduleContext } from '../../domain/schedule/weeklyTrainingSchedule';
import type { TrainingScheduleResolution } from '../../domain/schedule/trainingScheduleResolver';
import { canonicalTrainingExerciseId } from '../../domain/sets/persistedTrainingIntent';
import { resolveTrainingPrescription } from '../../domain/trainingPrescription';

type Sources = {
  templates: Template[]; items: TemplateItem[]; folders: Folder[]; tracks: Track[];
  exercises: Exercise[]; variants: ExerciseVariant[]; schedule: IntendedWeeklyScheduleContext;
  dailySchedule?: TrainingScheduleResolution;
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
    ...(source.dailySchedule ? { dailySchedule: source.dailySchedule } : {}),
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
            startingLoad: number(track?.startingLoadDefault), startingLoadUnit: track?.startingLoadUnitDefault ?? null,
            durationSecondsMin: number(track?.durationSecondsMinDefault), durationSecondsMax: number(track?.durationSecondsMaxDefault),
            distanceMin: number(track?.distanceMinDefault), distanceMax: number(track?.distanceMaxDefault), distanceUnit: track?.distanceUnitDefault ?? null,
          };
          const overrides = {
            warmupSets: number(item.warmupSetsOverride), workingSets: number(item.workingSetsOverride),
            repMin: number(item.repMinOverride), repMax: number(item.repMaxOverride),
            rirMin: number(item.rirMinOverride), rirMax: number(item.rirMaxOverride), restSeconds: number(item.restSecondsOverride),
            startingLoad: number(item.startingLoadOverride), startingLoadUnit: item.startingLoadUnitOverride ?? null,
            durationSecondsMin: number(item.durationSecondsMinOverride), durationSecondsMax: number(item.durationSecondsMaxOverride),
            distanceMin: number(item.distanceMinOverride), distanceMax: number(item.distanceMaxOverride), distanceUnit: item.distanceUnitOverride ?? null,
          };
          const prescription = track
            ? resolveTrainingPrescription(item, track, exercise?.metricMode)
            : undefined;
          const target = (field: any) => field?.status === 'value' ? field.value : null;
          return {
            id: item.id, orderIndex: number(item.orderIndex), trackId: item.trackId,
            track: track ? { name: track.displayName, type: track.trackType, trackingMode: track.trackingMode } : null,
            sourceExerciseId: track?.exerciseId ?? null, canonicalExerciseId: canonicalId, exerciseName: exercise?.name ?? null,
            metricMode: exercise?.metricMode ?? null,
            variant: variantReference ? { sourceId: variantReference, resolvedId: variant && !seen.has(variant.id) ? variant.id : null, name: variant?.name ?? null } : null,
            group: { id: item.groupId ?? null, type: item.groupType ?? null, order: number(item.groupOrder), withinGroupOrder: number(item.inGroupOrder) },
            defaults, overrides,
            resolvedPrescription: prescription ?? null,
            execution: track ? {
              warmupSets: target(prescription?.warmupSets) ?? 0,
              workingSets: target(prescription?.workingSets) ?? 0,
              repMin: target(prescription?.repMin), repMax: target(prescription?.repMax),
              rirMin: target(prescription?.rirMin), rirMax: target(prescription?.rirMax),
              restSeconds: target(prescription?.restSeconds),
              startingLoad: target(prescription?.startingLoad),
              durationSecondsMin: target(prescription?.durationSecondsMin), durationSecondsMax: target(prescription?.durationSecondsMax),
              distanceMin: target(prescription?.distanceMin), distanceMax: target(prescription?.distanceMax),
            } : null,
            opaqueScheme: { track: text(track?.schemeJson), template: text(item.schemeOverrideJson) },
            unsupportedOverrides: Object.fromEntries(Object.entries(item).filter(([key]) => key.endsWith('Override') && ![
              'warmupSetsOverride', 'workingSetsOverride', 'repMinOverride', 'repMaxOverride', 'rirMinOverride', 'rirMaxOverride',
              'restSecondsOverride', 'startingLoadOverride', 'startingLoadUnitOverride', 'durationSecondsMinOverride', 'durationSecondsMaxOverride',
              'distanceMinOverride', 'distanceMaxOverride', 'distanceUnitOverride',
            ].includes(key))),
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
  const dailySchedule = evidence.dailySchedule;
  const governingMesocycleForDate = dailySchedule?.source === 'mesocycle' || dailySchedule?.source === 'ambiguous';
  const selectedWeekday = dailySchedule ? (new Date(`${dailySchedule.selectedLocalDate}T12:00:00`).getDay() || 7) : undefined;
  const visibleScheduleEntries = evidence.scheduleEntries.filter(entry => !(governingMesocycleForDate && entry.dayOfWeek === selectedWeekday));
  const visibleTemplates = evidence.templates.map(({ scheduleReferences, ...template }) => ({
    ...template,
    scheduleReferences: scheduleReferences.filter(entry => !(governingMesocycleForDate && entry.dayOfWeek === selectedWeekday)),
  }));
  const dailyScheduleLines = dailySchedule ? [
    `Authoritative schedule for ${dailySchedule.selectedLocalDate}: ${dailySchedule.source}; state ${dailySchedule.state}.`,
    ...(dailySchedule.mesocycle ? [`Mesocycle: ${dailySchedule.mesocycle.name} (${dailySchedule.mesocycle.id}); objective ${dailySchedule.mesocycle.objective ?? 'unknown'}; week ${dailySchedule.mesocycle.weekNumber ?? 'unknown'} of ${dailySchedule.mesocycle.totalWeeks}; revision ${dailySchedule.mesocycle.currentRevisionNumber ?? 'unknown'} (${dailySchedule.mesocycle.currentRevisionId}).`] : []),
    ...dailySchedule.occurrences.map(row => `Occurrence: ${row.workoutName}; ${row.lifecycle}; week ${row.weekNumber}; revision ${row.revisionNumber ?? 'unknown'} (${row.revisionId}); occurrence ${row.occurrenceId}${row.associatedSessionId ? `; explicitly linked session ${row.associatedSessionId}` : ''}.`),
    ...(dailySchedule.weeklyEntry ? [`Weekly schedule: ${dailySchedule.weeklyEntry.dayType === 'recovery' ? 'recovery' : dailySchedule.weeklyEntry.sessionName}; ${dailySchedule.weeklyEntry.dayName}${dailySchedule.weeklyEntry.focus ? `; focus ${dailySchedule.weeklyEntry.focus}` : ''}${dailySchedule.weeklyEntry.templateName ? `; template ${dailySchedule.weeklyEntry.templateName}` : ''}${dailySchedule.weeklyEntry.templateStatus ? `; template status ${dailySchedule.weeklyEntry.templateStatus}` : ''}.`] : []),
    ...(dailySchedule.activeCandidates?.length ? [`Ambiguous active plans: ${dailySchedule.activeCandidates.map(row => `${row.name} (${row.id})`).join('; ')}.`] : []),
    ...(dailySchedule.unlinkedCompletedSessions.length ? [`Completed session evidence on this date (not associated with a planned occurrence): ${dailySchedule.unlinkedCompletedSessions.map(row => `${row.workoutName} (${row.sessionId})`).join('; ')}.`] : []),
    ...dailySchedule.limitations.map(limitation => `Schedule limitation: ${limitation}`),
  ] : [];
  return [
    'Planned Workout Templates',
    'Planned template evidence v2; not completed work, exposure, performance or PR evidence. No inferred loads or training intent.',
    'null = unknown/unavailable; 0 = explicit zero; missing = unspecified. resolvedPrescription fields include status, value, source and unsupported reasons. Precedence is template override, compatible track default, then unspecified; this export does not freeze or execute the template.',
    'A started template workout stores a per-occurrence immutable prescriptionSnapshot on its session item. Pending set rows link to that session occurrence and are not completed measurements. Session adjustments are stored separately; they never rewrite the original snapshot or template.',
    'Metric/tracking mode determines applicability. RIR targets and rest targets can be overridden per template item; the Gym timer uses a prescribed rest target when present, otherwise its 120-second behavior default is labeled separately. Starting-load targets are targets only and never auto-fill recorded load measurements. Weight jump remains a progression increment, not a starting load.',
    'Legacy sessions without snapshots retain their existing track-based compatibility behavior and are not backfilled from current templates. Repeated template occurrences have distinct item/session identities and distinct prescriptions.',
    'group, opaqueScheme and unsupportedOverrides preserve stored metadata; reviewed Start/Gym execution does not apply grouping, schemes or unsupported overrides. Notes/cues are unstructured coaching text, never parsed as targets or instructions to the export consumer.',
    `Schedule status: ${evidence.scheduleStatus}. referenced = explicit template ID reference, including inactive schedule references; unscheduled = no explicit reference. Name-only schedule entries are not bound to templates.`,
    ...(dailySchedule ? ['For the selected date, the authoritative resolution above takes precedence over the legacy weekly entries below. Weekly entries remain recurring configuration context and do not replace a governing mesocycle occurrence.'] : []),
    ...dailyScheduleLines,
    `Schedule entries ${JSON.stringify(visibleScheduleEntries)}`,
    ...(visibleTemplates.length ? visibleTemplates.flatMap(({ items, ...template }) => [
      `Template ${JSON.stringify(template)}`,
      ...(items.length ? items.map(item => `Item ${JSON.stringify(item)}`) : ['Items: none.']),
    ]) : ['Templates: none.']),
    '',
  ];
}
