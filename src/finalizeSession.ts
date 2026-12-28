import { db, Readiness, SessionSummary, StoredPR, UUID } from "./db";
import { computeAndStorePRsForSession, type PREvaluation } from "./prs";
import type { PRHit } from "./prs";
import { computeSessionTotalLifted } from "./lib/sessionTotalLifted";
import { dispatchCoachDashboardRefresh } from "./lib/coachDashboardEvents";
import { requireTechniqueRecording, sessionHasTrainingIntent } from './domain/sets/recordingIntentWorkflow';

/**
 * Shared helper for Gym's current live finalize write contract.
 *
 * This intentionally preserves Gym's existing runtime behavior:
 * - sets endedAt
 * - stores trimmed notes
 * - stores prsJson using the current Gym PR engine
 * - updates template.lastPerformedAt
 *
 * It does not adopt the richer finalizeSession() payload contract yet.
 */
export async function finalizeGymSessionWrites(
  sessionId: UUID,
  opts?: { notes?: string }
): Promise<{ endedAt: number; prsJson: string; prHits: PRHit[]; prEvaluation?: PREvaluation }> {
  const sess = await db.sessions.get(sessionId);
  if (!sess) throw new Error("finalizeGymSessionWrites: session not found");

  if (await sessionHasTrainingIntent(sessionId)) {
    requireTechniqueRecording();
    const result = await db.transaction('rw', [db.sessions, db.sets, db.sessionItems, db.tracks, db.exercises, db.trackPrs, db.templates, db.mesocycleOccurrences], async () => {
      const current = await db.sessions.get(sessionId);
      if (!current || current.deletedAt) throw new Error('Session is unavailable.');
      // Serialize overlapping finish requests. Never erase committed evidence or
      // reinterpret an already completed session after a historical correction.
      if (current.endedAt) return { endedAt: current.endedAt, prsJson: current.prsJson ?? '[]', prHits: [] as PRHit[] };
      const endedAt = Date.now();
      await db.sessions.update(sessionId, { endedAt, notes: (opts?.notes ?? current.notes ?? '').trim() || undefined });
      if (current.plannedOccurrenceId) await db.mesocycleOccurrences.update(current.plannedOccurrenceId, { status: "completed" });
      const prEvaluation = await computeAndStorePRsForSession(sessionId, { structuredWorkflow: 'gym' });
      const prHits = prEvaluation.hits, prsJson = JSON.stringify(prHits);
      await db.sessions.update(sessionId, { prsJson });
      if (current.templateId) await db.templates.update(current.templateId, { lastPerformedAt: endedAt } as any);
      return { endedAt, prsJson, prHits, prEvaluation };
    });
    dispatchCoachDashboardRefresh('session:update');
    return result;
  }

  if (sess.plannedOccurrenceId) {
    const endedAt = Date.now();
    const notes = (opts?.notes ?? sess.notes ?? "").trim() || undefined;
    await db.transaction("rw", [db.sessions, db.mesocycleOccurrences], async () => {
      await db.sessions.update(sessionId, { notes, endedAt });
      await db.mesocycleOccurrences.update(sess.plannedOccurrenceId!, { status: "completed" });
    });
    const prHits = await computeAndStorePRsForSession(sessionId);
    const prsJson = JSON.stringify(prHits ?? []);
    await db.sessions.update(sessionId, { prsJson });
    dispatchCoachDashboardRefresh("session:update");
    return { endedAt, prsJson, prHits };
  }

  const endedAt = Date.now();
  const notes = (opts?.notes ?? sess.notes ?? "").trim() || undefined;

  await db.sessions.update(sessionId, {
    notes,
    endedAt,
  });

  const prHits = await computeAndStorePRsForSession(sessionId);
  const prsJson = JSON.stringify(prHits ?? []);
  await db.sessions.update(sessionId, { prsJson });

  if (sess.templateId) {
    await db.templates.update(sess.templateId, { lastPerformedAt: endedAt } as any);
  }

  dispatchCoachDashboardRefresh("session:update");
  return { endedAt, prsJson, prHits };
}

/**
 * Finalizes a session (finish-only intelligence):
 * - sets endedAt (if missing)
 * - stores readiness (optional)
 * - computes working-only volume + counts
 * - computes PR hits (post-session only)
 * - stores session.summary + session.prs
 * - updates template.lastPerformedAt (finish-only)
 */
export async function finalizeSession(
  sessionId: UUID,
  opts?: { notes?: string; readiness?: Readiness }
): Promise<{ endedAt: number; summary: SessionSummary; prs: StoredPR[] }> {
  const sess = await db.sessions.get(sessionId);
  if (!sess) throw new Error("finalizeSession: session not found");

  const readiness = opts?.readiness ?? sess.readiness ?? "Normal";
  const notes = (opts?.notes ?? sess.notes ?? "").trim() || undefined;
  const { endedAt, prHits } = await finalizeGymSessionWrites(sessionId, { notes });

  // Load session items for exercise count
  const sessionItems = await db.sessionItems.where("sessionId").equals(sessionId).toArray();
  const sessionSets = await db.sets.where("sessionId").equals(sessionId).toArray();
  const completedRemovedOccurrences = new Set(sessionSets
    .filter(set => !!set.completedAt && !!set.sessionItemId)
    .map(set => set.sessionItemId!));
  const exerciseCount =
    sessionItems.length > 0
      ? sessionItems.filter(item => !item.removedAt || completedRemovedOccurrences.has(item.id)).length
      : sessionSets.reduce((acc, s) => {
          acc.add(s.trackId);
          return acc;
        }, new Set<string>()).size;

  // Load working sets
  const working = await db.sets
    .where("sessionId")
    .equals(sessionId)
    .and((s) => s.setType === "working")
    .toArray();

  const isCompletedWorking = (s: any) =>
    (typeof s.reps === "number" && s.reps > 0) ||
    (typeof s.seconds === "number" && s.seconds > 0) ||
    typeof s.weight === "number";

  const completedWorking = working.filter(isCompletedWorking);

  const trackIds = Array.from(new Set(completedWorking.map((s) => s.trackId).filter(Boolean)));
  const tracks = (await db.tracks.bulkGet(trackIds)).filter(Boolean) as any[];
  const trackById = new Map(tracks.map((track) => [track.id, track]));
  const exerciseIds = Array.from(new Set(tracks.map((track) => track.exerciseId).filter(Boolean)));
  const exercises = (await db.exercises.bulkGet(exerciseIds as any)).filter(Boolean) as any[];
  const exerciseById = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const bodyMetrics = ((await (db as any).bodyMetrics?.toArray?.()) ?? []) as any[];

  const totalVolume = computeSessionTotalLifted({
    sets: completedWorking,
    sessionAt: endedAt,
    trackById,
    exerciseById,
    bodyMetrics,
    includeSetTypes: ["working"],
  });

  const durationSeconds =
    endedAt && sess.startedAt ? Math.max(0, Math.round((endedAt - sess.startedAt) / 1000)) : undefined;

  // Legacy richer finalize path: approximate StoredPR rows from the current PR engine.
  const prs: StoredPR[] = [];
  for (const hit of prHits) {
    if (hit.hits.includes("volume") && hit.volume) {
      prs.push({
        trackId: hit.trackId,
        prType: "volume" as any,
        value: hit.volume.value,
        prevBest: undefined,
        setEntryId: undefined as any,
      });
    }
    if (hit.hits.includes("weight") && hit.weight) {
      prs.push({
        trackId: hit.trackId,
        prType: "weight" as any,
        value: hit.weight.weight,
        prevBest: undefined,
        setEntryId: undefined as any,
      });
    }
    if (hit.hits.includes("e1rm") && hit.e1rm) {
      prs.push({
        trackId: hit.trackId,
        prType: "e1rm" as any,
        value: hit.e1rm.value,
        prevBest: undefined,
        setEntryId: undefined as any,
      });
    }
  }

  const summary: SessionSummary = {
    durationSeconds,
    exerciseCount,
    workingSetCount: completedWorking.length,
    totalVolume: Math.round(totalVolume),
    prCount: prs.length,
    // prExerciseNames filled later (we’ll do it in SessionCompletePage using track names)
  };

  await db.transaction("rw", db.sessions, async () => {
    await db.sessions.update(sessionId, {
      readiness,
      summary,
      prs,
    });
  });

  return { endedAt, summary, prs };
}
