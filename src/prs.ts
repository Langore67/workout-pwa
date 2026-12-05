import { db, SetEntry, TrackPRs, Track } from './db';
import Dexie from 'dexie';
import { computeE1RM, computeScoredE1RM } from "./strength/Strength";
import { resolvePRCandidate, ordinaryPRAwardCompatibility, type PRCandidateDecision } from './domain/sets/personalRecordEligibility';

export type PRType = 'volume' | 'weight' | 'e1rm';

export interface PRHit {
  trackId: string;
  trackName: string;
  hits: PRType[];
  volume?: { weight: number; reps: number; value: number };
  weight?: { weight: number; reps: number };
  e1rm?: { weight: number; reps: number; value: number };
}

function epleyE1RM(weight: number, reps: number): number {
  return computeE1RM(weight, reps);
}

function prOrder(t: PRType): number {
  // Priority: volume, then weight, then e1rm
  if (t === 'volume') return 0;
  if (t === 'weight') return 1;
  return 2;
}

export type PREvaluation = {
  candidates: PRCandidateDecision[];
  comparisons: { setId: string; metric: PRType; compatible: boolean; reasons: string[] }[];
  // Transient presentation evidence from the actual metric-selection branches.
  // Compatibility alone does not establish that a metric was scored.
  metricOutcomes?: { trackId: string; metric: PRType; status: 'evaluated' | 'unscored' | 'unavailable' }[];
  hits: PRHit[];
  proposedRecords: TrackPRs[];
};

/** Read-only evaluation of the same PR kernel. Hits are proposals, never awards. */
export async function previewPRsForSession(sessionId: string): Promise<PREvaluation> {
  return evaluateSessionPRs(sessionId, false, true);
}

type StructuredPRWorkflow = { structuredWorkflow: 'gym' | 'v2Import' };
export function computeAndStorePRsForSession(sessionId: string, options: StructuredPRWorkflow): Promise<PREvaluation>;
export function computeAndStorePRsForSession(sessionId: string, options?: { isolatedStructuredAwards: true }): Promise<PRHit[]>;
export async function computeAndStorePRsForSession(sessionId: string, options?: { isolatedStructuredAwards: true } | StructuredPRWorkflow): Promise<PRHit[] | PREvaluation> {
  if (options) {
    // Dynamic loading keeps ordinary Node parser imports independent of Vite's
    // capability module. Keep any caller transaction alive during that import.
    const { requireTechniqueRecording } = await Dexie.waitFor(import('./domain/sets/recordingIntentWorkflow'));
    requireTechniqueRecording(); // Same build capability as recording and import.
    const evaluation = await db.transaction('rw', [db.sessions, db.sets, db.sessionItems, db.tracks, db.exercises, db.trackPrs], async () =>
      evaluateSessionPRs(sessionId, true, true));
    // Workflow callers need the deterministic candidate/comparison reasons as
    // well as committed hits. The original API keeps its PRHit[] contract.
    return 'structuredWorkflow' in options ? evaluation : evaluation.hits;
  }
  return (await evaluateSessionPRs(sessionId, true, false)).hits;
}

async function evaluateSessionPRs(sessionId: string, persist: boolean, structuredAwards: boolean): Promise<PREvaluation> {
  const evaluation: PREvaluation = { candidates: [], comparisons: [], hits: [], proposedRecords: [] };
  const sets = await db.sets.where('sessionId').equals(sessionId).toArray();
  if (!sets.length) return evaluation;

  const working = sets.filter(
    s => s.setType === 'working' && typeof s.weight === 'number' && typeof s.reps === 'number'
  );
  const [sessionItems, exercises] = await Promise.all([db.sessionItems.toArray(), db.exercises.toArray()]);
  const allTrackIds = Array.from(new Set(sets.map(s => s.trackId)));
  const tracks = (await db.tracks.bulkGet(allTrackIds)).filter(Boolean) as Track[];
  const trackById = new Map(tracks.map(t => [t.id, t]));
  for (const set of sets) {
    const track = trackById.get(set.trackId);
    evaluation.candidates.push(track ? resolvePRCandidate({ set, track, exercises, sessionItems })
      : { setId: set.id, trackId: set.trackId, structured: set.trainingIntent !== undefined, eligible: false, reasons: ['missing_track'] });
  }
  const bySet = new Map(evaluation.candidates.map(row => [row.setId, row]));
  const session = evaluation.candidates.some(row => row.structured) ? await db.sessions.get(sessionId) : undefined;
  const trackIds = Array.from(new Set(working.map(s => s.trackId)));

  const hits: PRHit[] = [];

  for (const trackId of trackIds) {
    const track = trackById.get(trackId);
    if (!track) continue;
    const rows = working.filter(s => s.trackId === trackId && bySet.get(s.id)?.eligible) as SetEntry[];
    const existing = await db.trackPrs.get(trackId);
    const compare = async (set: SetEntry, metric: PRType): Promise<boolean> => {
      const candidate = bySet.get(set.id)!;
      if (!candidate.structured) return true;
      if (!structuredAwards) {
        evaluation.comparisons.push({ setId: set.id, metric, compatible: false, reasons: ['structured_awards_inactive'] }); return false;
      }
      if (!session || session.deletedAt || (persist && (!Number.isFinite(session.endedAt) || Number(session.endedAt) <= 0))) {
        evaluation.comparisons.push({ setId: set.id, metric, compatible: false, reasons: ['completed_session_required'] }); return false;
      }
      if (candidate.identity?.executionStandard.kind === 'cohort') {
        const result = ordinaryPRAwardCompatibility(candidate, []);
        evaluation.comparisons.push({ setId: set.id, metric, ...result }); return false;
      }
      const prefix = metric === 'volume' ? 'bestVolume' : metric === 'weight' ? 'bestWeight' : 'bestE1RM';
      const value = existing?.[`${prefix}Value` as keyof TrackPRs];
      let sources: PRCandidateDecision[] = [];
      if (value !== undefined) {
        const sourceSessionId = existing?.[`${prefix}SessionId` as keyof TrackPRs];
        const at = existing?.[`${prefix}At` as keyof TrackPRs];
        const weight = metric === 'weight' ? value : existing?.[`${prefix}Weight` as keyof TrackPRs];
        const reps = existing?.[`${prefix}Reps` as keyof TrackPRs];
        const sourceSession = typeof sourceSessionId === 'string' ? await db.sessions.get(sourceSessionId) : undefined;
        const sourceSets = sourceSession && !sourceSession.deletedAt ? (await db.sets.where('sessionId').equals(sourceSession.id).toArray())
          .filter(row => row.trackId === trackId && row.createdAt === at && row.weight === weight && row.reps === reps
            && (metric === 'volume' ? Number(row.weight) * Number(row.reps) === value
              : metric === 'e1rm' ? computeScoredE1RM(Number(row.weight), Number(row.reps)) === value : row.weight === value)) : [];
        if (!sourceSets.length) {
          evaluation.comparisons.push({ setId: set.id, metric, compatible: false, reasons: ['pr_source_not_resolvable'] }); return false;
        }
        sources = sourceSets.map(row => resolvePRCandidate({ set: row, track, exercises, sessionItems }));
      }
      const result = ordinaryPRAwardCompatibility(candidate, sources);
      evaluation.comparisons.push({ setId: set.id, metric, ...result });
      return result.compatible;
    };

    let bestVol: { weight: number; reps: number; value: number; at: number } | null = null;
    let bestWt: { weight: number; reps: number; at: number } | null = null;
    let bestE: { weight: number; reps: number; value: number; at: number } | null = null;
    let comparableE1RM = false;

    for (const s of rows) {
      const w = s.weight as number;
      const r = s.reps as number;
      const at = s.createdAt;

      const vol = w * r;
      if (await compare(s, 'volume')) if (!bestVol || vol > bestVol.value) bestVol = { weight: w, reps: r, value: vol, at };

      if (await compare(s, 'weight')) if (!bestWt || w > bestWt.weight || (w === bestWt.weight && r > bestWt.reps)) bestWt = { weight: w, reps: r, at };

      const e = computeScoredE1RM(w, r);
      const comparable = await compare(s, 'e1rm');
      comparableE1RM ||= comparable;
      if (comparable && e > 0 && (!bestE || e > bestE.value)) {
        bestE = { weight: w, reps: r, value: e, at };
      }
    }

    if (evaluation.candidates.some(c => c.trackId === trackId && c.structured)) {
      (evaluation.metricOutcomes ??= []).push(
        { trackId, metric: 'volume', status: bestVol ? 'evaluated' : 'unavailable' },
        { trackId, metric: 'weight', status: bestWt ? 'evaluated' : 'unavailable' },
        { trackId, metric: 'e1rm', status: bestE ? 'evaluated' : comparableE1RM ? 'unscored' : 'unavailable' },
      );
    }

    const updated: TrackPRs = existing ?? { trackId, updatedAt: Date.now() };

    const curHit: PRHit = { trackId, trackName: track.displayName, hits: [] };

    // Volume PR (single set)
    if (bestVol) {
      const isBetter = (updated.bestVolumeValue ?? -Infinity) < bestVol.value;
      if (isBetter) {
        updated.bestVolumeValue = bestVol.value;
        updated.bestVolumeWeight = bestVol.weight;
        updated.bestVolumeReps = bestVol.reps;
        updated.bestVolumeAt = bestVol.at;
        updated.bestVolumeSessionId = sessionId;
        curHit.hits.push('volume');
      }
      curHit.volume = { weight: bestVol.weight, reps: bestVol.reps, value: bestVol.value };
    }

    // Weight PR
    if (bestWt) {
      const prevW = updated.bestWeightValue ?? -Infinity;
      const prevR = updated.bestWeightReps ?? -Infinity;
      const isBetter = bestWt.weight > prevW || (bestWt.weight === prevW && bestWt.reps > prevR);
      if (isBetter) {
        updated.bestWeightValue = bestWt.weight;
        updated.bestWeightReps = bestWt.reps;
        updated.bestWeightAt = bestWt.at;
        updated.bestWeightSessionId = sessionId;
        curHit.hits.push('weight');
      }
      curHit.weight = { weight: bestWt.weight, reps: bestWt.reps };
    }

    // e1RM PR (Epley, reps <= 12)
    if (bestE) {
      const isBetter = (updated.bestE1RMValue ?? -Infinity) < bestE.value;
      if (isBetter) {
        updated.bestE1RMValue = bestE.value;
        updated.bestE1RMWeight = bestE.weight;
        updated.bestE1RMReps = bestE.reps;
        updated.bestE1RMAt = bestE.at;
        updated.bestE1RMSessionId = sessionId;
        curHit.hits.push('e1rm');
      }
      curHit.e1rm = { weight: bestE.weight, reps: bestE.reps, value: bestE.value };
    }

    if (curHit.hits.length > 0) {
      updated.updatedAt = Date.now();
      evaluation.proposedRecords.push(updated);
      if (persist) await db.trackPrs.put(updated);
      hits.push(curHit);
    }
  }

  hits.sort((a, b) => {
    const ao = Math.min(...a.hits.map(prOrder));
    const bo = Math.min(...b.hits.map(prOrder));
    return ao - bo;
  });

  evaluation.hits = hits;
  return evaluation;
}
