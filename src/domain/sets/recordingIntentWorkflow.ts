import { db, type SetEntry, type SessionItem } from '../../db';
import { uuid } from '../../utils';
import { V2_ISOLATED_IMPORT_ENABLED } from '../import/ifWorkoutV2';
import { addTrainingIntentSet, patchTrainingIntentRecordingSet } from './trainingIntentRepository';

export const TECHNIQUE_RECORDING_ENABLED = V2_ISOLATED_IMPORT_ENABLED;
export function requireTechniqueRecording() {
  if (!TECHNIQUE_RECORDING_ENABLED) throw new Error('Technique recording is inactive pending analytical and PR safety approval.');
}
export async function intentOccurrence(sessionId: string, trackId: string, create = false): Promise<SessionItem | undefined> {
  const items = (await db.sessionItems.where('sessionId').equals(sessionId).toArray()).filter(i => i.trackId === trackId);
  if (items.length > 1) throw new Error('Multiple exercise occurrences require explicit occurrence selection.');
  if (items.length) return items[0];
  if (!create) return undefined;
  requireTechniqueRecording();
  const session = await db.sessions.get(sessionId);
  if (!session) throw new Error('Session not found.');
  // Gym switches from template fallback to occurrence plan when the first item
  // exists. Preserve that entire factual plan, not just the designated exercise.
  const existing = await db.sessionItems.where('sessionId').equals(sessionId).toArray();
  if (!existing.length && session.templateId) {
    const plan = await db.templateItems.where('templateId').equals(session.templateId).sortBy('orderIndex');
    for (const planned of plan) {
      const { id: _id, templateId: _templateId, createdAt: _createdAt, ...structure } = planned;
      await db.sessionItems.add({ ...structure, id: uuid(), sessionId, createdAt: Date.now() });
    }
    const materialized = await intentOccurrence(sessionId, trackId);
    if (materialized) return materialized;
  }
  const item: SessionItem = { id: uuid(), sessionId, trackId, orderIndex: (await db.sessionItems.where('sessionId').equals(sessionId).count()), createdAt: Date.now() };
  await db.sessionItems.add(item);
  return item;
}
export async function sessionHasTrainingIntent(sessionId: string) {
  const [sets, items] = await Promise.all([db.sets.where('sessionId').equals(sessionId).toArray(), db.sessionItems.where('sessionId').equals(sessionId).toArray()]);
  return sets.some(s => s.trainingIntent !== undefined) || items.some(i => i.trainingIntent !== undefined);
}
export async function rejectIntentInLegacySession(sessionId: string) {
  if (await sessionHasTrainingIntent(sessionId)) throw new Error('Legacy workflow cannot edit or finalize structured training intent. Use the intent-aware workflow.');
}
export async function updateRecordingSetSafely(id: string, patch: Partial<SetEntry>) {
  return db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets], async () => {
    const set = await db.sets.get(id);
    if (!set) throw new Error('Set not found.');
    const items = (await db.sessionItems.where('sessionId').equals(set.sessionId).toArray()).filter(i => i.trackId === set.trackId);
    const item = set.trainingIntent ? items.find(i => i.id === set.trainingIntent!.occurrenceId) : items.find(i => i.trainingIntent);
    if (set.trainingIntent || item?.trainingIntent) {
      requireTechniqueRecording();
      if (!item || items.length !== 1) throw new Error('Intent occurrence requires explicit unambiguous linkage.');
      await patchTrainingIntentRecordingSet(id, item.id, patch);
    } else await db.sets.update(id, patch);
  });
}
export async function addRecordingSetSafely(set: SetEntry) {
  return db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets], async () => {
    const item = await intentOccurrence(set.sessionId, set.trackId);
    if (item?.trainingIntent) {
      requireTechniqueRecording();
      await addTrainingIntentSet(set, item.id);
    } else await db.sets.add(set);
  });
}
