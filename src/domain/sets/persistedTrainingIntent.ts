import type { Exercise, Session, SessionItem, SetEntry, Track } from '../../db';
import {
  TECHNIQUE_TRAINING_CONTRACT_VERSION, describeLegacyPerformedIntent,
  resolvePerformedTrainingContract, validateTechniqueDesignation,
  type PerformedTrainingResolution, type TechniqueDesignation, type TrainingObjective,
} from './techniqueTrainingContract';

export type OccurrenceTrainingIntent = {
  contractVersion: typeof TECHNIQUE_TRAINING_CONTRACT_VERSION;
  exerciseId: string;
  designation: TechniqueDesignation;
};
export type RecordedIntentContext = {
  exerciseId: string;
  set: { setType: SetEntry['setType']; notes?: string };
  track: { trackType: string };
  performedExercise?: TechniqueDesignation;
  setOverride?: TechniqueDesignation;
};
export type SetTrainingIntent = {
  contractVersion: typeof TECHNIQUE_TRAINING_CONTRACT_VERSION;
  occurrenceId: string;
  override?: TechniqueDesignation;
  snapshot?: {
    capturedAt: number;
    operation: 'completion' | 'preserve_before_defaults_change' | 'explicit_correction';
    context: RecordedIntentContext;
  };
};
export type TrainingIntentRecords = {
  exercises: readonly Exercise[]; tracks: readonly Track[]; sessions: readonly Session[];
  sessionItems: readonly SessionItem[]; sets: readonly SetEntry[];
};
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object'
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!plain(a) || !plain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
};
function keys(value: unknown, allowed: string[], required: string[], label: string): asserts value is Record<string, unknown> {
  if (!plain(value)) throw new Error(`${label}: expected a plain object.`);
  if (Object.keys(value).some(k => !allowed.includes(k)) || required.some(k => !Object.prototype.hasOwnProperty.call(value, k))) throw new Error(`${label}: missing or unexpected fields.`);
}
function designation(value: unknown, label: string) {
  const validation = validateTechniqueDesignation(value);
  if (validation.state !== 'valid') throw new Error(`${label}: ${validation.issues.map(i => `${i.path}: ${i.message}`).join(' ') || 'Missing designation.'}`);
}
function version(value: unknown) {
  if (value !== TECHNIQUE_TRAINING_CONTRACT_VERSION) throw new Error('Unsupported training-intent contract version.');
}
export function assertOccurrenceTrainingIntent(value: unknown): asserts value is OccurrenceTrainingIntent {
  keys(value, ['contractVersion', 'exerciseId', 'designation'], ['contractVersion', 'exerciseId', 'designation'], 'Occurrence intent');
  version(value.contractVersion);
  if (!text(value.exerciseId)) throw new Error('Occurrence intent requires a canonical exercise ID.');
  designation(value.designation, 'Occurrence designation');
}
export function assertSetTrainingIntent(value: unknown): asserts value is SetTrainingIntent {
  keys(value, ['contractVersion', 'occurrenceId', 'override', 'snapshot'], ['contractVersion', 'occurrenceId'], 'Set intent');
  version(value.contractVersion);
  if (!text(value.occurrenceId)) throw new Error('Set intent requires an occurrence ID.');
  if ('override' in value) designation(value.override, 'Set override');
  if ('snapshot' in value) {
    const snapshot = value.snapshot;
    keys(snapshot, ['capturedAt', 'operation', 'context'], ['capturedAt', 'operation', 'context'], 'Intent snapshot');
    if (typeof snapshot.capturedAt !== 'number' || !Number.isFinite(snapshot.capturedAt) || snapshot.capturedAt <= 0) throw new Error('Invalid intent snapshot timestamp.');
    if (typeof snapshot.operation !== 'string' || !['completion', 'preserve_before_defaults_change', 'explicit_correction'].includes(snapshot.operation)) throw new Error('Invalid intent snapshot operation.');
    const context = snapshot.context;
    keys(context, ['exerciseId', 'set', 'track', 'performedExercise', 'setOverride'], ['exerciseId', 'set', 'track'], 'Snapshot context');
    if (!text(context.exerciseId)) throw new Error('Invalid snapshot exercise identity.');
    keys(context.set, ['setType', 'notes'], ['setType'], 'Snapshot set context');
    if (typeof context.set.setType !== 'string' || !['warmup', 'working', 'drop', 'failure'].includes(context.set.setType)) throw new Error('Invalid snapshot set type.');
    if ('notes' in context.set && typeof context.set.notes !== 'string') throw new Error('Invalid snapshot intent tokens.');
    keys(context.track, ['trackType'], ['trackType'], 'Snapshot track context');
    if (typeof context.track.trackType !== 'string') throw new Error('Invalid snapshot track type.');
    if ('performedExercise' in context) designation(context.performedExercise, 'Snapshot occurrence designation');
    if ('setOverride' in context) designation(context.setOverride, 'Snapshot set designation');
    if (!same(context.setOverride, value.override)) throw new Error('Snapshot and recorded override differ.');
    assertUsableResolution(resolvePerformedTrainingContract(context as unknown as RecordedIntentContext));
  }
}
export function assertUsableResolution(result: PerformedTrainingResolution) {
  if (['invalid', 'incomplete', 'conflicting'].includes(result.state)) throw new Error(`Invalid effective training intent: ${result.issues.map(i => `${i.path}: ${i.code}`).join(', ')}`);
}

/** Exact-ID merge traversal only. No alias/name repair or cohort reassignment. */
export function canonicalTrainingExerciseId(track: Track, exercises: readonly Exercise[]): string {
  const byId = new Map(exercises.map(e => [e.id, e]));
  const seen = new Set<string>();
  let exercise = byId.get(track.exerciseId);
  while (exercise?.mergedIntoExerciseId) {
    if (seen.has(exercise.id)) throw new Error('Cyclic training-intent exercise identity.');
    seen.add(exercise.id); exercise = byId.get(exercise.mergedIntoExerciseId);
  }
  if (!exercise) throw new Error('Unresolved training-intent exercise identity.');
  return exercise.id;
}

/** Reads are pure: old records never gain metadata. Snapshot context wins over
 * current defaults, notes and track intent for previously completed work. */
export function resolveStoredTrainingIntent(set: SetEntry, occurrence: SessionItem, track: Track, exerciseId: string): PerformedTrainingResolution {
  if (set.sessionId !== occurrence.sessionId || set.trackId !== occurrence.trackId || track.id !== set.trackId) throw new Error('Training-intent occurrence relationship conflict.');
  if (occurrence.trainingIntent !== undefined) {
    assertOccurrenceTrainingIntent(occurrence.trainingIntent);
    if (occurrence.trainingIntent.exerciseId !== exerciseId) throw new Error('Occurrence canonical identity changed; explicit reconciliation required.');
  }
  if (set.trainingIntent !== undefined) {
    assertSetTrainingIntent(set.trainingIntent);
    if (set.trainingIntent.occurrenceId !== occurrence.id) throw new Error('Set belongs to a different training-intent occurrence.');
    if (set.trainingIntent.snapshot) {
      if (set.trainingIntent.snapshot.context.exerciseId !== exerciseId) throw new Error('Snapshot canonical identity changed; explicit reconciliation required.');
      return resolvePerformedTrainingContract(set.trainingIntent.snapshot.context);
    }
  }
  const result = resolvePerformedTrainingContract({ exerciseId, set, track,
    performedExercise: occurrence.trainingIntent?.designation, setOverride: set.trainingIntent?.override });
  assertUsableResolution(result);
  return result;
}

/** Snapshot only resolver inputs, not load/reps/RIR, human explanations or a
 * duplicate analytical decision. Exact token evidence comes from I.7.B itself. */
export function captureTrainingIntentContext(set: SetEntry, occurrence: SessionItem, track: Track, exerciseId: string): RecordedIntentContext {
  const notes = describeLegacyPerformedIntent(set, track).exactTokens.map(t => t.fragment).join(' | ');
  const context: RecordedIntentContext = { exerciseId, set: { setType: set.setType, ...(notes ? { notes } : {}) }, track: { trackType: track.trackType },
    ...(occurrence.trainingIntent ? { performedExercise: structuredClone(occurrence.trainingIntent.designation) } : {}),
    ...(set.trainingIntent?.override ? { setOverride: structuredClone(set.trainingIntent.override) } : {}) };
  assertUsableResolution(resolvePerformedTrainingContract(context));
  return context;
}

/** Full graph validation is opt-in at new write and restore boundaries. Records
 * with no new metadata retain old permissive identity/intent compatibility. */
export function assertTrainingIntentRecords(records: TrainingIntentRecords): void {
  if (!records.sessionItems.some(i => i.trainingIntent !== undefined) && !records.sets.some(s => s.trainingIntent !== undefined)) return;
  const tracks = new Map(records.tracks.map(t => [t.id, t]));
  const items = new Map(records.sessionItems.map(i => [i.id, i]));
  const sessions = new Set(records.sessions.map(s => s.id));
  for (const item of records.sessionItems) {
    if (item.trainingIntent === undefined) continue;
    assertOccurrenceTrainingIntent(item.trainingIntent);
    const track = tracks.get(item.trackId);
    if (!track || !sessions.has(item.sessionId)) throw new Error(`Unresolved training-intent occurrence ${item.id}.`);
    const exerciseId = canonicalTrainingExerciseId(track, records.exercises);
    if (item.trainingIntent.exerciseId !== exerciseId) throw new Error('Occurrence canonical identity mismatch.');
    assertUsableResolution(resolvePerformedTrainingContract({ exerciseId, set: { setType: 'working' }, track, performedExercise: item.trainingIntent.designation }));
  }
  for (const set of records.sets) {
    const candidates = records.sessionItems.filter(i => i.sessionId === set.sessionId && i.trackId === set.trackId);
    if (set.trainingIntent === undefined && !candidates.some(i => i.trainingIntent !== undefined)) continue;
    if (set.trainingIntent !== undefined) assertSetTrainingIntent(set.trainingIntent);
    const item = set.trainingIntent ? items.get(set.trainingIntent.occurrenceId) : candidates.length === 1 ? candidates[0] : undefined;
    const track = tracks.get(set.trackId);
    if (!item || !track || !sessions.has(set.sessionId)) throw new Error('Missing or ambiguous training-intent occurrence.');
    if (set.completedAt && !set.trainingIntent?.snapshot) throw new Error('Completed intent-enabled set requires frozen context.');
    resolveStoredTrainingIntent(set, item, track, canonicalTrainingExerciseId(track, records.exercises));
  }
}

/** Future recording workflow must explicitly opt in; no existing writer calls it. */
export function newRecordingTrainingDesignation(objective: Exclude<TrainingObjective, 'unspecified'> = 'ordinary'): TechniqueDesignation {
  return { objective, exposure: 'productive' };
}

/** Copies into a NEW occurrence must omit performed metadata unless a future,
 * separately approved workflow explicitly designates the new work. */
export function omitPerformedTrainingIntent<T extends { trainingIntent?: unknown }>(record: T): Omit<T, 'trainingIntent'> {
  const { trainingIntent: _omitted, ...copy } = record;
  return copy;
}

export function assertTrainingIntentTrackReassignment(trackIds: readonly string[], records: TrainingIntentRecords): void {
  const ids = new Set(trackIds);
  if (records.sessionItems.some(i => ids.has(i.trackId) && i.trainingIntent !== undefined)
    || records.sets.some(s => ids.has(s.trackId) && s.trainingIntent !== undefined)) {
    throw new Error('Recorded training intent requires explicit identity/cohort reconciliation before track reassignment.');
  }
}

/** Merge/repoint protection, not an automatic cohort migration. */
export function assertTrainingIntentExerciseReassignment(sourceIds: readonly string[], records: TrainingIntentRecords): void {
  if (!records.sessionItems.some(i => i.trainingIntent !== undefined) && !records.sets.some(s => s.trainingIntent !== undefined)) return;
  const sources = new Set(sourceIds);
  const affectedTracks = records.tracks.filter(track => {
    try { return sources.has(canonicalTrainingExerciseId(track, records.exercises)); }
    catch { return false; }
  }).map(track => track.id);
  assertTrainingIntentTrackReassignment(affectedTracks, records);
  if (records.sessionItems.some(i => i.trainingIntent && sources.has(i.trainingIntent.exerciseId))
    || records.sets.some(s => s.trainingIntent?.snapshot && sources.has(s.trainingIntent.snapshot.context.exerciseId))) {
    throw new Error('Recorded training intent requires explicit canonical-identity reconciliation before merge.');
  }
}
