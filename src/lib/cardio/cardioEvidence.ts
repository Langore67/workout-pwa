import type { Session } from '../../db';
import type { CanonicalCardioActivity } from './canonicalCardioActivity';

/** Additive Session property; no index or database-version change. */
export type PersistedCardioEvidence = {
  version: '1.0';
  completed: true;
  activityDate: string;
  observedTimestamps?: CanonicalCardioActivity['timestamps'];
  storageAnchor?: { epochMilliseconds: number; observed: false; reason: 'missing_observed_start' | 'unresolved_local_start'; timeZone: string };
  identity?: NonNullable<CanonicalCardioActivity['identity']> & { canonicalProvider: string };
  provenance: CanonicalCardioActivity['provenance'];
  estimates?: CanonicalCardioActivity['estimates'];
  observations?: CanonicalCardioActivity['observations'];
};

export function canonicalCardioEvidence(session: Pick<Session, 'cardioEvidence'>): PersistedCardioEvidence | undefined {
  return session.cardioEvidence?.version === '1.0' && session.cardioEvidence.completed === true ? session.cardioEvidence : undefined;
}

export function observedCardioTime(evidence: PersistedCardioEvidence, endpoint: 'start' | 'end'): number | undefined {
  const value = evidence.observedTimestamps?.[endpoint];
  return value?.kind === 'instant' ? Date.parse(value.value) : undefined;
}

/** New dedicated activities use reported measurements only, never storage duration. */
export function reportedCardioDuration(session: Pick<Session, 'cardioMetrics'>): number | undefined {
  return session.cardioMetrics?.activeDurationSeconds ?? session.cardioMetrics?.durationSeconds ?? session.cardioMetrics?.elapsedDurationSeconds;
}

/** Calendar windows use confirmed dates for new imports, never synthetic clock precision. */
export function cardioInWindow(event: { startedAt: number; cardioEvidence?: PersistedCardioEvidence }, start: number, end: number, endExclusive = false): boolean {
  if (!event.cardioEvidence) return event.startedAt >= start && (endExclusive ? event.startedAt < end : event.startedAt <= end);
  const key = (at: number) => {
    const date = new Date(at);
    return `${date.getFullYear().toString().padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const date = event.cardioEvidence.activityDate;
  return (start === Number.NEGATIVE_INFINITY || date >= key(start)) &&
    (end === Number.POSITIVE_INFINITY || date <= key(endExclusive ? end - 1 : end));
}

/** Explicit aliases only. Unknown providers retain their exact identity. */
export function canonicalCardioProvider(provider: string): string {
  const alias = provider.trim().toLowerCase();
  if (['mapmywalk', 'map my walk', 'map-my-walk', 'map_my_walk'].includes(alias)) return 'mapmywalk';
  if (['mapmyfitness', 'map my fitness', 'map-my-fitness', 'map_my_fitness'].includes(alias)) return 'mapmyfitness';
  return provider;
}
