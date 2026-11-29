import { db, type SessionItem, type SetEntry } from '../../db';
import {
  TECHNIQUE_TRAINING_CONTRACT_VERSION, validateTechniqueDesignation,
  type TechniqueDesignation,
} from './techniqueTrainingContract';
import {
  assertTrainingIntentRecords, canonicalTrainingExerciseId, captureTrainingIntentContext,
  type SetTrainingIntent, type TrainingIntentRecords,
} from './persistedTrainingIntent';

export async function readTrainingIntentRecords(): Promise<TrainingIntentRecords> {
  const [exercises, tracks, sessions, sessionItems, sets] = await Promise.all([
    db.exercises.toArray(), db.tracks.toArray(), db.sessions.toArray(), db.sessionItems.toArray(), db.sets.toArray(),
  ]);
  return { exercises, tracks, sessions, sessionItems, sets };
}
async function write<T>(operation: () => Promise<T>): Promise<T> {
  return db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets], async () => {
    const result = await operation();
    assertTrainingIntentRecords(await readTrainingIntentRecords());
    return result;
  });
}
function checked(raw: unknown): TechniqueDesignation {
  const result = validateTechniqueDesignation(raw);
  if (result.state !== 'valid') throw new Error(`Invalid training designation: ${result.issues.map(i => i.message).join(' ')}`);
  return result.value!;
}
async function context(occurrenceId: string, set?: SetEntry) {
  const item = await db.sessionItems.get(occurrenceId);
  if (!item) throw new Error('Training occurrence not found.');
  const track = await db.tracks.get(item.trackId);
  if (!track || !await db.sessions.get(item.sessionId)) throw new Error('Training occurrence has missing session/track.');
  if (set && (set.sessionId !== item.sessionId || set.trackId !== item.trackId)) throw new Error('Set and occurrence identity differ.');
  const exerciseId = canonicalTrainingExerciseId(track, await db.exercises.toArray());
  return { item, track, exerciseId };
}
function metadata(occurrenceId: string, override?: TechniqueDesignation): SetTrainingIntent {
  return { contractVersion: TECHNIQUE_TRAINING_CONTRACT_VERSION, occurrenceId, ...(override === undefined ? {} : { override }) };
}
async function frozen(set: SetEntry, occurrenceId: string, operation: NonNullable<SetTrainingIntent['snapshot']>['operation']) {
  const { item, track, exerciseId } = await context(occurrenceId, set);
  return { ...set.trainingIntent!, snapshot: { capturedAt: Date.now(), operation, context: captureTrainingIntentContext(set, item, track, exerciseId) } };
}

/** Explicit prospective operation only. Pins completed context BEFORE changing
 * defaults; no reads, imports or unrelated edits call this operation. */
export async function setOccurrenceTrainingIntent(occurrenceId: string, raw: unknown | undefined): Promise<void> {
  const designation = raw === undefined ? undefined : checked(raw);
  await write(async () => {
    const { item, exerciseId } = await context(occurrenceId);
    const peers = await db.sessionItems.where('sessionId').equals(item.sessionId).toArray();
    const sets = (await db.sets.where('sessionId').equals(item.sessionId).toArray()).filter(s => s.trackId === item.trackId);
    for (const set of sets) {
      if (set.trainingIntent && set.trainingIntent.occurrenceId !== item.id) continue;
      if (!set.trainingIntent && peers.filter(i => i.trackId === set.trackId).length !== 1) throw new Error('Ambiguous legacy set occurrence; explicit linkage required.');
      if (set.completedAt && !set.trainingIntent?.snapshot) {
        const linked = { ...set, trainingIntent: set.trainingIntent ?? metadata(item.id) };
        await db.sets.update(set.id, { trainingIntent: await frozen(linked, item.id, 'preserve_before_defaults_change') });
      }
    }
    await db.sessionItems.update(item.id, { trainingIntent: designation === undefined ? undefined : { contractVersion: TECHNIQUE_TRAINING_CONTRACT_VERSION, exerciseId, designation } });
  });
}

/** Opt-in future creation path. Existing Gym/import/template writers are untouched. */
export async function addTrainingIntentSet(set: SetEntry, occurrenceId: string, override?: unknown): Promise<void> {
  if (set.trainingIntent !== undefined) throw new Error('Supply overrides through the validated argument, not raw metadata.');
  await write(async () => {
    await context(occurrenceId, set);
    const row = { ...set, trainingIntent: metadata(occurrenceId, override === undefined ? undefined : checked(override)) };
    if (row.completedAt) row.trainingIntent = await frozen(row, occurrenceId, 'completion');
    await db.sets.add(row);
  });
}

export async function completeTrainingIntentSet(setId: string, occurrenceId: string, completedAt = Date.now()): Promise<void> {
  if (!Number.isFinite(completedAt) || completedAt <= 0) throw new Error('Invalid completion timestamp.');
  await write(async () => {
    const set = await db.sets.get(setId);
    if (!set) throw new Error('Set not found.');
    await context(occurrenceId, set);
    if (set.trainingIntent && set.trainingIntent.occurrenceId !== occurrenceId) throw new Error('Cannot move intent to another occurrence.');
    if (set.completedAt) {
      if (set.trainingIntent?.snapshot) return;
      throw new Error('Already-completed legacy work requires an explicit correction, not completion.');
    }
    const row = { ...set, completedAt, trainingIntent: set.trainingIntent ?? metadata(occurrenceId) };
    await db.sets.update(setId, { completedAt, trainingIntent: set.trainingIntent?.snapshot ? set.trainingIntent : await frozen(row, occurrenceId, 'completion') });
  });
}

async function changeOverride(setId: string, occurrenceId: string, raw: unknown | undefined, correction: boolean) {
  const override = raw === undefined ? undefined : checked(raw);
  await write(async () => {
    const set = await db.sets.get(setId);
    if (!set) throw new Error('Set not found.');
    await context(occurrenceId, set);
    if (set.trainingIntent && set.trainingIntent.occurrenceId !== occurrenceId) throw new Error('Cannot move intent to another occurrence.');
    if (Boolean(set.completedAt || set.trainingIntent?.snapshot) !== correction) throw new Error(correction ? 'Correction requires previously completed work.' : 'Completed intent changes require explicit correction.');
    const row = { ...set, trainingIntent: metadata(occurrenceId, override) };
    if (correction) row.trainingIntent = await frozen(row, occurrenceId, 'explicit_correction');
    await db.sets.update(setId, { trainingIntent: row.trainingIntent });
  });
}
/** undefined removes the override; on completed work use the separate correction API. */
export const setTrainingIntentOverride = (setId: string, occurrenceId: string, raw?: unknown) => changeOverride(setId, occurrenceId, raw, false);
export const correctCompletedTrainingIntent = (setId: string, occurrenceId: string, raw?: unknown) => changeOverride(setId, occurrenceId, raw, true);

/** No metadata validation/backfill is needed for unrelated measurement edits.
 * A snapshot deliberately retains original intent even if an exact token is edited. */
export async function patchTrainingSetMeasurements(setId: string, patch: Pick<Partial<SetEntry>, 'weight' | 'reps' | 'rir' | 'notes' | 'seconds' | 'distance' | 'distanceUnit'>): Promise<void> {
  if (Object.keys(patch).some(k => !['weight', 'reps', 'rir', 'notes', 'seconds', 'distance', 'distanceUnit'].includes(k))) throw new Error('Only measurement/note edits are supported.');
  await db.transaction('rw', db.sets, async () => {
    if (!await db.sets.get(setId)) throw new Error('Set not found.');
    await db.sets.update(setId, patch);
  });
}

/** Recording adapter only; completed context is never rebuilt during ordinary edits. */
export async function patchTrainingIntentRecordingSet(setId: string, occurrenceId: string, patch: Partial<SetEntry>): Promise<void> {
  const allowed = ['weight', 'reps', 'rir', 'notes', 'seconds', 'distance', 'distanceUnit', 'setType', 'completedAt'];
  if (Object.keys(patch).some(k => !allowed.includes(k))) throw new Error('Unsupported recording field.');
  if ('setType' in patch && !['warmup', 'working', 'drop', 'failure'].includes(String(patch.setType))) throw new Error('Unsupported recorded set type.');
  await write(async () => {
    const set = await db.sets.get(setId);
    if (!set) throw new Error('Set not found.');
    await context(occurrenceId, set);
    if (set.trainingIntent?.snapshot && patch.setType !== undefined && patch.setType !== set.setType) throw new Error('Completed set type requires a separately approved historical correction; intent snapshot retained.');
    const { completedAt, ...measurements } = patch;
    await db.sets.update(setId, measurements);
    if ('completedAt' in patch) {
      if (completedAt === undefined) await db.sets.update(setId, { completedAt: undefined }); // retain snapshot on undo
      else await completeTrainingIntentSet(setId, occurrenceId, completedAt);
    }
  });
}

export async function correctCompletedTrainingIntentSelection(occurrenceId: string, setIds: string[], overrides: (set: SetEntry) => TechniqueDesignation | undefined): Promise<void> {
  if (!setIds.length || new Set(setIds).size !== setIds.length) throw new Error('Select distinct completed sets to correct.');
  await write(async () => {
    for (const id of setIds) {
      const set = await db.sets.get(id);
      if (!set || !set.completedAt) throw new Error('Correction scope contains missing or incomplete work.');
      await context(occurrenceId, set);
      await correctCompletedTrainingIntent(id, occurrenceId, overrides(set));
    }
  });
}
