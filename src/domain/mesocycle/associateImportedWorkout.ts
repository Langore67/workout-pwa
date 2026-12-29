import { db } from "../../db";
import { canonicalTrainingExerciseId } from "../sets/persistedTrainingIntent";

/** Explicitly associate a completed import with one reviewed occurrence.
 * This is retrospective comparison evidence; it never creates frozen targets. */
export async function associateImportedWorkoutWithOccurrence(sessionId: string, occurrenceId: string) {
  return db.transaction("rw", [db.sessions, db.mesocycles, db.mesocycleRevisions,
    db.mesocycleWorkoutDefinitions, db.mesocycleOccurrences, db.sessionItems,
    db.tracks, db.exercises], async () => {
    const [session, occurrence] = await Promise.all([
      db.sessions.get(sessionId), db.mesocycleOccurrences.get(occurrenceId),
    ]);
    if (!session?.endedAt || session.deletedAt) throw new Error("Only a saved, completed workout can be associated.");
    if (session.plannedOccurrenceId || session.mesocycleRevisionId) throw new Error("This workout already has a planned association.");
    if (!occurrence || !["scheduled", "retired"].includes(occurrence.status) || occurrence.sessionId) {
      throw new Error("That planned occurrence is already started, completed, skipped, or unavailable.");
    }

    const [plan, revision, definition, competingSession] = await Promise.all([
      db.mesocycles.get(occurrence.mesocycleId),
      db.mesocycleRevisions.get(occurrence.revisionId),
      db.mesocycleWorkoutDefinitions.get(occurrence.workoutDefinitionId),
      db.sessions.where("plannedOccurrenceId").equals(occurrenceId).first(),
    ]);
    if (!plan || !revision || revision.mesocycleId !== plan.id || !definition
      || definition.revisionId !== revision.id || definition.id !== occurrence.workoutDefinitionId) {
      throw new Error("The selected plan revision or workout definition is unavailable.");
    }
    if (plan.status === "draft") throw new Error("A draft mesocycle occurrence cannot be associated with completed workout history.");
    if (competingSession) throw new Error("A workout is already linked to that planned occurrence.");

    const sessionItems = await db.sessionItems.where("sessionId").equals(sessionId).toArray();
    if (sessionItems.some(item => item.prescriptionSnapshot || item.prescriptionAdjustments?.length
      || item.plannedExerciseOccurrenceId || item.substitutesPlannedExerciseOccurrenceId)) {
      throw new Error("This workout already contains occurrence-level prescription evidence and cannot be retrospectively linked.");
    }

    const plannedItems = occurrence.exercisePrescriptions
      ?? definition.exerciseOccurrences.map(item => ({ sourceExerciseOccurrenceId: item.id, ...item }));
    const [tracks, exercises] = await Promise.all([db.tracks.toArray(), db.exercises.toArray()]);
    const trackById = new Map(tracks.map(track => [track.id, track]));
    const exerciseById = new Map(exercises.map(exercise => [exercise.id, exercise]));
    const canonicalId = (trackId: string) => {
      const track = trackById.get(trackId);
      return track ? canonicalTrainingExerciseId(track, exercises) : undefined;
    };
    const sameCanonicalExercise = (importedTrackId: string, plannedTrackId: string, plannedExerciseId: string) => {
      const imported = trackById.get(importedTrackId), planned = trackById.get(plannedTrackId);
      if (!imported || !planned || !exerciseById.has(plannedExerciseId)) return undefined;
      const importedExerciseId = canonicalId(importedTrackId), plannedCanonicalId = canonicalId(plannedTrackId);
      if (importedExerciseId !== plannedCanonicalId || importedExerciseId !== canonicalTrainingExerciseId({ ...planned, exerciseId: plannedExerciseId }, exercises)) return undefined;
      return importedExerciseId;
    };
    const compatibleTracks = (importedTrackId: string, plannedTrackId: string) => {
      const imported = trackById.get(importedTrackId), planned = trackById.get(plannedTrackId);
      return !!imported && !!planned && imported.trackType === planned.trackType
        && imported.trackingMode === planned.trackingMode && imported.variantId === planned.variantId;
    };
    const byTrack = <T extends { trackId: string }>(rows: T[]) => {
      const map = new Map<string, T[]>();
      for (const row of rows) map.set(row.trackId, [...(map.get(row.trackId) ?? []), row]);
      return map;
    };
    const plannedByTrack = byTrack(plannedItems), importedByTrack = byTrack(sessionItems);
    const plannedByExercise = byTrack(plannedItems.flatMap(item => {
      const exerciseId = canonicalId(item.trackId);
      return exerciseId ? [{ ...item, trackId: exerciseId }] : [];
    }));
    const importedByExercise = byTrack(sessionItems.flatMap(item => {
      const exerciseId = canonicalId(item.trackId);
      return exerciseId ? [{ ...item, trackId: exerciseId }] : [];
    }));

    // Bind only unique one-to-one matches. Repeated or ambiguous exercise/track
    // occurrences remain incomparable instead of assigning work arbitrarily.
    const unresolved = new Set<string>();
    for (const item of sessionItems) {
      const exactPlanned = plannedByTrack.get(item.trackId) ?? [];
      const exactImported = importedByTrack.get(item.trackId) ?? [];
      const exerciseId = canonicalId(item.trackId);
      const possiblePlans = plannedItems.filter(row => sameCanonicalExercise(item.trackId, row.trackId, row.exerciseId));
      const compatiblePlans = possiblePlans.filter(row => compatibleTracks(item.trackId, row.trackId));
      if (exactPlanned.length === 1 && exactImported.length === 1 && compatiblePlans.some(row => row.sourceExerciseOccurrenceId === exactPlanned[0].sourceExerciseOccurrenceId)) {
        await db.sessionItems.update(item.id, { plannedExerciseOccurrenceId: exactPlanned[0].sourceExerciseOccurrenceId });
        continue;
      }
      const plannedForExercise = exerciseId ? plannedByExercise.get(exerciseId) ?? [] : [];
      const importedForExercise = exerciseId ? importedByExercise.get(exerciseId) ?? [] : [];
      if (compatiblePlans.length === 1 && plannedForExercise.length === 1 && importedForExercise.length === 1) {
        await db.sessionItems.update(item.id, { plannedExerciseOccurrenceId: plannedForExercise[0].sourceExerciseOccurrenceId });
      } else {
        for (const row of possiblePlans) unresolved.add(row.sourceExerciseOccurrenceId);
      }
    }

    await db.sessions.update(sessionId, {
      plannedOccurrenceId: occurrence.id,
      mesocycleRevisionId: revision.id,
      plannedAssociationMode: "selected_after_completion",
      ...(unresolved.size ? { unresolvedPlannedExerciseOccurrenceIds: [...unresolved] } : {}),
    });
    await db.mesocycleOccurrences.update(occurrence.id, { status: "completed", sessionId });
    return { sessionId, occurrenceId: occurrence.id, revisionId: revision.id };
  });
}
