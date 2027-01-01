import { db, type Session, type TemplateItem } from "../../db";
import { buildSessionPrescriptionSnapshot } from "../trainingPrescription";
import { canonicalTrainingExerciseId } from "../sets/persistedTrainingIntent";
import { uuid } from "../../utils";
import { resolveTrainingScheduleForDate } from "../schedule/trainingScheduleResolver";
import { getWeeklyTrainingSchedule } from "../schedule/weeklyTrainingSchedule";

export async function startMesocycleWorkout(occurrenceId: string, selectedExerciseOccurrenceIds: string[], options: { now?: number; makeId?: () => string } = {}) {
  const now = options.now ?? Date.now(), makeId = options.makeId ?? uuid, sessionId = makeId();
  await db.transaction("rw", [db.app_meta, db.mesocycles, db.mesocycleRevisions, db.mesocycleWorkoutDefinitions, db.mesocycleOccurrences,
    db.sessions, db.sessionItems, db.sets, db.tracks, db.exercises, db.templates], async () => {
    const occurrence = await db.mesocycleOccurrences.get(occurrenceId);
    if (!occurrence || occurrence.status !== "scheduled") throw new Error("This planned workout is no longer available to start.");
    const plan = await db.mesocycles.get(occurrence.mesocycleId);
    if (!plan || plan.status !== "active" || occurrence.revisionId !== plan.currentRevisionId) throw new Error("Activate the current mesocycle revision before starting this workout.");
    const resolution = resolveTrainingScheduleForDate({
      selectedLocalDate: occurrence.date,
      weeklySchedule: await getWeeklyTrainingSchedule(),
      templates: await db.templates.toArray(),
      plans: await db.mesocycles.toArray(),
      revisions: await db.mesocycleRevisions.toArray(),
      definitions: await db.mesocycleWorkoutDefinitions.toArray(),
      occurrences: await db.mesocycleOccurrences.toArray(),
    });
    if (resolution.source !== "mesocycle" || resolution.mesocycle?.id !== plan.id
      || !resolution.occurrences.some(row => row.occurrenceId === occurrence.id && row.lifecycle === "scheduled")) {
      throw new Error("This occurrence is not the authoritative scheduled workout for its date. Review the current schedule before starting.");
    }
    const definition = await db.mesocycleWorkoutDefinitions.get(occurrence.workoutDefinitionId);
    if (!definition) throw new Error("The planned workout definition is missing.");
    const items = occurrence.exercisePrescriptions ?? definition.exerciseOccurrences.map(item => ({ sourceExerciseOccurrenceId: item.id, ...item }));
    const selected = new Set(selectedExerciseOccurrenceIds);
    if ([...selected].some(id => !items.some(item => item.sourceExerciseOccurrenceId === id))) throw new Error("Selection changed. Review the planned workout again.");
    const required = items.filter(item => item.selection === "required");
    if (required.some(item => !selected.has(item.sourceExerciseOccurrenceId))) throw new Error("Select every required exercise occurrence.");
    if (definition.selectionMode === "choose_one" && selected.size !== 1) throw new Error("Choose exactly one exercise occurrence for this workout.");
    const alternating = new Map<string, number>();
    for (const item of items.filter(row => row.selection === "alternating")) {
      if (!item.alternateGroupId) throw new Error(`Alternating exercise ${item.sourceExerciseOccurrenceId} has no alternate group.`);
      if (selected.has(item.sourceExerciseOccurrenceId)) alternating.set(item.alternateGroupId, (alternating.get(item.alternateGroupId) ?? 0) + 1);
    }
    for (const [groupId, count] of alternating) if (count > 1) throw new Error(`Choose only one exercise from alternating group ${groupId}.`);
    const exerciseItems = items.filter(item => selected.has(item.sourceExerciseOccurrenceId));
    if (!exerciseItems.length) throw new Error("Select at least one exercise occurrence.");
    const [tracks, exercises, template] = await Promise.all([
      db.tracks.bulkGet([...new Set(exerciseItems.map(item => item.trackId))]), db.exercises.toArray(), definition.templateId ? db.templates.get(definition.templateId) : undefined,
    ]);
    const trackById = new Map((tracks.filter(Boolean) as any[]).map(row => [row.id, row]));
    const exerciseById = new Map(exercises.map(row => [row.id, row]));
    const sessionItems: any[] = [], pendingSets: any[] = [];
    let tick = 0;
    for (const [index, planned] of exerciseItems.entries()) {
      const track = trackById.get(planned.trackId), exercise = exerciseById.get(planned.exerciseId);
      if (!track || !exercise || canonicalTrainingExerciseId(track, exercises) !== exercise.id) throw new Error(`Exercise/track identity changed for planned occurrence ${planned.sourceExerciseOccurrenceId}.`);
      const occurrenceSessionItemId = makeId();
      const canonical = canonicalTrainingExerciseId(track, exercises);
      const syntheticItem: Partial<TemplateItem> = {
        id: planned.sourceExerciseOccurrenceId, trackId: track.id, orderIndex: planned.orderIndex, notes: planned.notes,
        groupId: planned.group?.id, groupType: planned.group?.type, groupOrder: planned.group?.order, inGroupOrder: planned.group?.withinGroupOrder,
      };
      const snapshot = buildSessionPrescriptionSnapshot({ item: syntheticItem, track, exercise,
        mode: exercise.metricMode ?? (track.trackingMode === "timeSeconds" ? "time" : "reps"), occurrenceId: occurrenceSessionItemId,
        createdAt: now, templateId: definition.templateId, templateName: definition.name, source: "mesocycle", canonicalExerciseId: canonical,
        orderIndex: index, plannedOccurrenceId: occurrence.id, mesocycleRevisionId: occurrence.revisionId,
        plannedExerciseOccurrenceId: planned.sourceExerciseOccurrenceId });
      snapshot.templateItemId = undefined;
      snapshot.prescription = structuredClone(planned.prescription);
      snapshot.behavior.pendingWarmupSets = planned.prescription.warmupSets.status === "value"
        ? { count: planned.prescription.warmupSets.value, source: "prescription" } : { count: 0, source: "gym_behavior_default" };
      snapshot.behavior.pendingWorkingSets = planned.prescription.workingSets.status === "value"
        ? { count: planned.prescription.workingSets.value, source: "prescription" } : { count: 0, source: "gym_behavior_default" };
      snapshot.behavior.timerSeconds = planned.prescription.restSeconds.status === "value" && planned.prescription.restSeconds.value >= 0
        ? { value: planned.prescription.restSeconds.value, source: "prescription" } : { value: 120, source: "gym_behavior_default" };
      const sessionItem = { id: occurrenceSessionItemId, sessionId, trackId: track.id, orderIndex: index,
        notes: planned.notes, createdAt: now, plannedExerciseOccurrenceId: planned.sourceExerciseOccurrenceId,
        prescriptionSnapshot: snapshot, prescriptionAdjustments: [] };
      sessionItems.push(sessionItem);
      for (const [setType, count] of [["warmup", snapshot.behavior.pendingWarmupSets.count], ["working", snapshot.behavior.pendingWorkingSets.count]] as const)
        for (let i = 0; i < Math.max(0, count); i++) pendingSets.push({ id: makeId(), sessionId, sessionItemId: occurrenceSessionItemId, trackId: track.id, setType, createdAt: now + tick++ });
    }
    const session: Session = { id: sessionId, templateId: template?.id, templateName: definition.name, startedAt: now,
      plannedOccurrenceId: occurrence.id, mesocycleRevisionId: occurrence.revisionId, plannedAssociationMode: "frozen_at_start" };
    await db.sessions.add(session);
    await db.sessionItems.bulkAdd(sessionItems);
    if (pendingSets.length) await db.sets.bulkAdd(pendingSets);
    await db.mesocycleOccurrences.update(occurrence.id, { status: "started", sessionId });
  });
  return { sessionId };
}
