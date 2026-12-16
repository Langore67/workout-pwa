import { db } from "../db";
import type { Exercise, Session, Template, TemplateItem, Track } from "../db";
import { canonicalTrainingExerciseId } from "./sets/persistedTrainingIntent";
import { buildSessionPrescriptionSnapshot } from "./trainingPrescription";
import { uuid } from "../utils";

function effectiveMetricMode(exercise: Exercise | undefined, track: Track): Exercise["metricMode"] {
  return exercise?.metricMode ?? (track.trackingMode === "timeSeconds" ? "time" : "reps");
}

/** Atomically capture one immutable session occurrence and pending sets per template item. */
export async function createTemplateWorkout(templateId: string, options: { now?: number; makeId?: () => string } = {}) {
  const now = options.now ?? Date.now();
  const makeId = options.makeId ?? uuid;
  const sessionId = makeId();
  const createdItems: string[] = [];
  await db.transaction("rw", [db.sessions, db.templates, db.templateItems, db.tracks, db.exercises, db.sessionItems, db.sets], async () => {
    const template = await db.templates.get(templateId);
    if (!template) throw new Error("This workout template no longer exists.");
    if (template.archivedAt) throw new Error("This workout template is archived.");
    const templateItems = await db.templateItems.where("templateId").equals(templateId).sortBy("orderIndex");
    const trackIds = [...new Set(templateItems.map(item => item.trackId))];
    const [tracks, exercises] = await Promise.all([
      db.tracks.bulkGet(trackIds), db.exercises.toArray(),
    ]);
    const trackById = new Map((tracks.filter(Boolean) as Track[]).map(track => [track.id, track]));
    const exerciseById = new Map(exercises.map(exercise => [exercise.id, exercise]));
    const occurrenceRows: any[] = [];
    const setRows: any[] = [];
    let tick = 0;
    for (const [index, item] of templateItems.entries()) {
      const track = trackById.get(item.trackId);
      if (!track) throw new Error(`Cannot start: template item ${item.id} refers to a missing track.`);
      let canonicalExerciseId: string;
      try { canonicalExerciseId = canonicalTrainingExerciseId(track, exercises); }
      catch { throw new Error(`Cannot start: exercise identity for template item ${item.id} is unresolved.`); }
      const exercise = exerciseById.get(track.exerciseId);
      const metricMode = effectiveMetricMode(exercise, track);
      const occurrenceId = makeId();
      const snapshot = buildSessionPrescriptionSnapshot({
        item, track, exercise, mode: metricMode, occurrenceId, createdAt: now,
        templateId: template.id, templateName: template.name, source: "template",
        canonicalExerciseId, orderIndex: item.orderIndex ?? index,
      });
      occurrenceRows.push({
        id: occurrenceId, sessionId, templateItemId: item.id, trackId: track.id,
        orderIndex: item.orderIndex ?? index, notes: item.notes, createdAt: now,
        prescriptionSnapshot: snapshot, prescriptionAdjustments: [],
      });
      createdItems.push(occurrenceId);
      const pending = (setType: "warmup" | "working", count: number) => {
        for (let setIndex = 0; setIndex < Math.max(0, count); setIndex += 1) {
          setRows.push({ id: makeId(), sessionId, sessionItemId: occurrenceId, trackId: track.id, setType, createdAt: now + tick++ });
        }
      };
      pending("warmup", snapshot.behavior.pendingWarmupSets.count);
      pending("working", snapshot.behavior.pendingWorkingSets.count);
    }
    const session: Session = { id: sessionId, templateId: template.id, templateName: template.name, startedAt: now };
    await db.sessions.add(session);
    if (occurrenceRows.length) await db.sessionItems.bulkAdd(occurrenceRows);
    if (setRows.length) await db.sets.bulkAdd(setRows);
  });
  return { sessionId, sessionItemIds: createdItems };
}

export type TemplateWorkoutStartTemplate = Pick<Template, "id" | "name">;
export type TemplateWorkoutStartItem = Pick<TemplateItem, "id" | "trackId" | "orderIndex">;
