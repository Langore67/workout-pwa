import { db, type Session, type SetEntry, type Track } from '../../db';
import { uuid } from '../../utils';
import { validateCanonicalCardioActivity } from './validateCanonicalCardioActivity';
import type { CanonicalCardioActivity, CardioValidationDiagnostic } from './canonicalCardioActivity';
import { canonicalCardioEvidence, canonicalCardioProvider, observedCardioTime, type PersistedCardioEvidence } from './cardioEvidence';
import { cardioDistanceMeters } from './cardioMetrics';

export type CardioDuplicateFinding = {
  sessionId: string;
  kind: 'external_identity' | 'identity_conflict' | 'deleted_identity' | 'namespace_review' | 'heuristic';
  deleted: boolean;
  reasons: string[];
  conflictingFields: string[];
  /** Opaque comparison value, not a measured timestamp. */
  recordRevision: string;
};
type SessionPlan = Omit<Session, 'id' | 'updatedAt'>;
export type CardioImportReview = {
  reviewId: string;
  revision: string;
  candidate?: CanonicalCardioActivity;
  sessionPlan?: SessionPlan;
  diagnostics: CardioValidationDiagnostic[];
  duplicates: CardioDuplicateFinding[];
  canCommit: boolean;
};
export type CardioImportConfirmation = {
  confirmed: true;
  reviewId: string;
  revision: string;
  acknowledgedDuplicateSessionIds: string[];
};

export class CardioImportError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'CardioImportError'; }
}

// A prepared review is an ephemeral local object, not an authorization credential.
// Reopening/reloading requires a fresh preparation. No persisted review handles.
const prepared = new WeakMap<CardioImportReview, string>();
function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => JSON.stringify(key) + ':' + stable(item)).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}
function dateKey(epoch: number): string {
  const date = new Date(epoch);
  return `${date.getFullYear().toString().padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function conflicts(candidate: CanonicalCardioActivity, session: Session): string[] {
  const incoming = candidate.measurements, existing = session.cardioMetrics;
  const result: string[] = [];
  if (!incoming || !existing) return result;
  const close = (a: number, b: number) => Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(a), Math.abs(b));
  const incomingDistance = cardioDistanceMeters(incoming), existingDistance = cardioDistanceMeters(existing);
  if (incomingDistance !== undefined && existingDistance !== undefined && !close(incomingDistance, existingDistance)) result.push('distance');
  if (incoming.elevationGain !== undefined && existing.elevationGain !== undefined) {
    const metres = (n: number, unit?: string) => unit === 'ft' ? n * 0.3048 : n;
    if (!close(metres(incoming.elevationGain, incoming.elevationUnit), metres(existing.elevationGain, existing.elevationUnit))) result.push('elevationGain');
  }
  for (const key of ['activeDurationSeconds', 'elapsedDurationSeconds', 'durationSeconds', 'avgHrBpm', 'maxHrBpm', 'steps', 'energyKcal'] as const) {
    if (incoming[key] !== undefined && existing[key] !== undefined && !close(incoming[key]!, existing[key]!)) result.push(key);
  }
  for (const zone of incoming.heartRateZones?.zones ?? []) {
    const old = existing.heartRateZones?.zones.find(row => row.zone === zone.zone);
    if (old && !close(zone.seconds, old.seconds)) result.push(`heartRateZones.${zone.zone}`);
  }
  return result;
}

function legacyConditioningDistance(sessionId: string, sets: SetEntry[], tracksById: Map<string, Track>) {
  const evidence = sets.filter(set => set.sessionId === sessionId && !set.deletedAt &&
    tracksById.get(set.trackId)?.trackType === 'conditioning' && typeof set.distance === 'number' &&
    Number.isFinite(set.distance) && set.distance > 0 && set.distanceUnit !== 'steps');
  const meters = evidence.reduce((sum, set) => sum + set.distance! * (set.distanceUnit === 'm' || !set.distanceUnit ? 1 : 1000), 0);
  return { meters: meters > 0 ? meters : undefined, evidence };
}

function findDuplicates(candidate: CanonicalCardioActivity, sessions: Session[], sets: SetEntry[], tracks: Track[]): CardioDuplicateFinding[] {
  const findings: CardioDuplicateFinding[] = [];
  const identity = candidate.identity;
  const provider = identity && canonicalCardioProvider(identity.provider);
  const tracksById = new Map(tracks.map(track => [track.id, track]));
  for (const session of sessions) {
    const evidence = canonicalCardioEvidence(session);
    const oldIdentity = evidence?.identity ?? (session.cardioMetrics?.provider ? {
      provider: session.cardioMetrics.provider, providerWorkoutId: session.cardioMetrics.providerWorkoutId, namespace: undefined,
    } : undefined);
    const sameExternalId = identity?.providerWorkoutId !== undefined && oldIdentity?.providerWorkoutId === identity.providerWorkoutId &&
      canonicalCardioProvider(oldIdentity.provider) === provider;
    const sameNamespace = identity?.namespace !== undefined && oldIdentity?.namespace !== undefined && identity.namespace === oldIdentity.namespace;
    const uncertainNamespace = sameExternalId && (identity?.namespace === undefined || oldIdentity?.namespace === undefined);
    let kind: CardioDuplicateFinding['kind'] | undefined;
    const reasons: string[] = [];
    const conflictingFields = sameExternalId ? conflicts(candidate, session) : [];
    if (sameExternalId && sameNamespace) {
      kind = session.deletedAt ? 'deleted_identity' : conflictingFields.length ? 'identity_conflict' : 'external_identity';
      reasons.push(session.deletedAt ? 'Matching external identity belongs to a deleted activity; review separately.' : 'Confirmed provider, opaque workout ID and explicit namespace match.');
    } else if (uncertainNamespace) {
      kind = 'namespace_review'; reasons.push('Provider and workout ID match, but namespace equivalence is unconfirmed.');
    } else if (evidence || session.activityType || session.cardioMetrics) {
      const sameDate = candidate.activityDate === (evidence?.activityDate ?? dateKey(session.startedAt));
      const compatibleType = !candidate.activityType || !session.activityType || candidate.activityType === session.activityType;
      const distance = cardioDistanceMeters(candidate.measurements);
      const legacySetEvidence = legacyConditioningDistance(session.id, sets, tracksById);
      const oldDistance = cardioDistanceMeters(session.cardioMetrics) ?? legacySetEvidence.meters;
      const duration = candidate.measurements?.activeDurationSeconds ?? candidate.measurements?.durationSeconds ?? candidate.measurements?.elapsedDurationSeconds;
      const oldDuration = session.cardioMetrics?.activeDurationSeconds ?? session.cardioMetrics?.durationSeconds ?? session.cardioMetrics?.elapsedDurationSeconds;
      const similarDistance = distance !== undefined && oldDistance !== undefined && Math.abs(distance - oldDistance) <= Math.max(5, distance * 0.01);
      const similarDuration = duration !== undefined && oldDuration !== undefined && Math.abs(duration - oldDuration) <= Math.max(30, duration * 0.01);
      const start = candidate.timestamps?.start?.kind === 'instant' ? Date.parse(candidate.timestamps.start.value) : undefined;
      // Historical timestamps cannot be proven observed. New anchors are NEVER evidence.
      const oldStart = evidence ? observedCardioTime(evidence, 'start') : undefined;
      const similarStart = start !== undefined && oldStart !== undefined && Math.abs(start - oldStart) <= 10 * 60_000;
      const mapMyWalkDistanceMatch = provider === 'mapmywalk' && similarDistance;
      if (sameDate && compatibleType && (mapMyWalkDistanceMatch || (similarDistance && similarDuration) || (similarStart && (similarDistance || similarDuration)))) {
        kind = 'heuristic'; reasons.push(mapMyWalkDistanceMatch
          ? 'MapMyWalk activity has a compatible date/type and matching distance with a legacy activity; duration differences do not rule out a duplicate.'
          : 'Compatible activity date/type and similar recorded measurements; this may be a separate legitimate activity.');
      }
      if (kind) findings.push({ sessionId: session.id, kind, reasons, conflictingFields, deleted: !!session.deletedAt,
        recordRevision: stable({ session, conditioningDistanceEvidence: legacySetEvidence.evidence }) });
      continue;
    }
    if (kind) findings.push({ sessionId: session.id, kind, reasons, conflictingFields, deleted: !!session.deletedAt, recordRevision: stable(session) });
  }
  return findings.sort((a, b) => a.sessionId.localeCompare(b.sessionId));
}

function reviewData(input: unknown, sessions: Session[], sets: SetEntry[] = [], tracks: Track[] = []): Omit<CardioImportReview, 'reviewId' | 'revision'> {
  const validation = validateCanonicalCardioActivity(input);
  if (!validation.ok) return { diagnostics: validation.diagnostics, duplicates: [], canCommit: false };
  const candidate = validation.candidate;
  const diagnostics = [...validation.diagnostics];
  const evidence: PersistedCardioEvidence = { version: '1.0', completed: true, activityDate: candidate.activityDate,
    provenance: candidate.provenance,
    ...(candidate.timestamps ? { observedTimestamps: candidate.timestamps } : {}),
    ...(candidate.identity ? { identity: { ...candidate.identity, canonicalProvider: canonicalCardioProvider(candidate.identity.provider) } } : {}),
    ...(candidate.estimates ? { estimates: candidate.estimates } : {}),
    ...(candidate.observations ? { observations: candidate.observations } : {}),
  };
  let startedAt = observedCardioTime(evidence, 'start');
  if (startedAt === undefined) {
    // Required storage key only. Do not resolve local clock evidence or infer an end.
    startedAt = new Date(candidate.activityDate + 'T12:00:00').getTime();
    evidence.storageAnchor = { epochMilliseconds: startedAt, observed: false,
      reason: candidate.timestamps?.start ? 'unresolved_local_start' : 'missing_observed_start',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    diagnostics.push({ severity: 'warning', path: 'storageAnchor', code: 'synthetic_storage_anchor', message: 'Local midday is a storage anchor, not an observed start or measured duration.' });
    if (!Number.isFinite(startedAt) || dateKey(startedAt) !== candidate.activityDate) diagnostics.push({ severity: 'error', path: 'activityDate', code: 'unrepresentable_storage_date', message: 'The activity date cannot be represented in the current local storage timezone.' });
  }
  if (candidate.proposedStorageAnchor && candidate.proposedStorageAnchor.epochMilliseconds !== evidence.storageAnchor?.epochMilliseconds) {
    diagnostics.push({ severity: 'error', path: 'proposedStorageAnchor', code: 'anchor_policy_mismatch', message: 'The proposed anchor differs from the reviewed local-midday policy. Remove or correct the proposal.' });
  }
  const endedAt = observedCardioTime(evidence, 'end');
  const sessionPlan: SessionPlan = {
    templateName: candidate.title, startedAt, ...(endedAt === undefined ? {} : { endedAt }),
    ...(candidate.activityType ? { activityType: candidate.activityType } : {}),
    ...(candidate.cardioIntent ? { conditioningIntent: candidate.cardioIntent } : {}),
    ...(candidate.cardioFormat ? { cardioFormat: candidate.cardioFormat } : {}),
    cardioMetrics: { ...candidate.measurements, source: candidate.provenance.source,
      ...(evidence.identity ? { provider: evidence.identity.canonicalProvider, ...(evidence.identity.providerWorkoutId === undefined ? {} : { providerWorkoutId: evidence.identity.providerWorkoutId }) } : {}) },
    cardioEvidence: evidence,
    ...(candidate.observations?.length ? { notes: candidate.observations.map(row => row.text).join('\n\n') } : {}),
  };
  const duplicates = findDuplicates(candidate, sessions, sets, tracks);
  const deterministic = duplicates.filter(row => ['external_identity', 'identity_conflict', 'deleted_identity'].includes(row.kind));
  if (deterministic.length) diagnostics.push({ severity: 'error', path: 'identity', code: deterministic.length > 1 ? 'ambiguous_external_identity' : deterministic[0].kind,
    message: deterministic.length > 1 ? 'Multiple records match this external identity. Review them before importing.' : 'External identity already exists or requires deleted-record review. No overwrite or duplicate insertion is permitted.' });
  return { candidate, sessionPlan, diagnostics, duplicates, canCommit: !diagnostics.some(row => row.severity === 'error') };
}

/** Read-only preparation. Can be used by text, API or manual canonical adapters. */
export async function prepareCardioImport(input: unknown): Promise<CardioImportReview> {
  const [sessions, sets, tracks] = await Promise.all([db.sessions.toArray(), db.sets.toArray(), db.tracks.toArray()]);
  const data = reviewData(input, sessions, sets, tracks);
  const review = { ...data, reviewId: uuid(), revision: stable(data) };
  prepared.set(review, stable(review));
  return review;
}

/** Only sessions participate: duplicate recheck and insertion serialize together. */
export async function commitCardioImport(review: CardioImportReview, confirmation: CardioImportConfirmation): Promise<{ sessionId: string }> {
  if (!confirmation || confirmation.confirmed !== true || confirmation.reviewId !== review.reviewId || confirmation.revision !== review.revision ||
    prepared.get(review) !== stable(review)) throw new CardioImportError('stale_confirmation', 'Prepare again and explicitly confirm this unchanged preview.');
  if (!review.canCommit || !review.candidate) throw new CardioImportError('blocked_review', 'Resolve the blocking preview findings before importing.');
  const acknowledgements = confirmation.acknowledgedDuplicateSessionIds;
  const expected = review.duplicates.map(row => row.sessionId).sort();
  if (!Array.isArray(acknowledgements) || acknowledgements.some(id => typeof id !== 'string') ||
    stable([...acknowledgements].sort()) !== stable(expected)) throw new CardioImportError('duplicate_review_required', 'Explicitly review every possible duplicate before confirming a separate activity.');
  const candidate = structuredClone(review.candidate);
  const revision = review.revision;
  // Consume before awaiting the transaction, preventing concurrent reuse of one confirmation.
  prepared.delete(review);
  const result = await db.transaction('rw', db.sessions, db.sets, db.tracks, async () => {
    const [sessions, sets, tracks] = await Promise.all([db.sessions.toArray(), db.sets.toArray(), db.tracks.toArray()]);
    const current = reviewData(candidate, sessions, sets, tracks);
    if (stable(current) !== revision) throw new CardioImportError('stale_database', 'Relevant activity evidence or storage conditions changed. Prepare and review again.');
    if (!current.canCommit || !current.sessionPlan) throw new CardioImportError('blocked_review', 'Import is blocked by current validation or duplicate findings.');
    const sessionId = uuid();
    await db.sessions.add({ ...current.sessionPlan, id: sessionId, updatedAt: Date.now() });
    return { sessionId };
  });
  prepared.delete(review);
  return result;
}
