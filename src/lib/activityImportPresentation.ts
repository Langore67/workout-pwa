import type { Session } from '../db';
import type { CanonicalCardioActivity } from './cardio/canonicalCardioActivity';
import { canonicalCardioEvidence } from './cardio/cardioEvidence';

/** Presentation only: retain fractional seconds rather than rounding evidence. */
export function readableActivityDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60);
  const fraction = String(seconds).split('.')[1];
  const tail = String(Math.floor(seconds % 60)).padStart(2, '0') + (fraction ? `.${fraction}` : '');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${tail}` : `${minutes}:${tail}`;
}

export function readableObservedTime(time: NonNullable<CanonicalCardioActivity['timestamps']>['start']): string {
  if (!time) return 'Not supplied';
  if (time.kind === 'instant') return `${new Date(time.value).toLocaleString()} (device local time)`;
  // Format clock components without assigning a timezone/offset to local evidence.
  const readable = new Date(time.value + 'Z').toLocaleString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return `${readable} (local time${time.timeZone ? `, ${time.timeZone}` : ''})`;
}

type HistoryActivity = Pick<Session, 'id' | 'startedAt' | 'cardioEvidence'>;
const dateKey = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function historyKey(session: HistoryActivity) {
  const evidence = canonicalCardioEvidence(session);
  if (!evidence) return { date: dateKey(session.startedAt), cohort: '0:absolute', time: session.startedAt };
  const start = evidence.observedTimestamps?.start;
  if (start?.kind === 'instant') return { date: evidence.activityDate, cohort: '0:absolute', time: Date.parse(start.value) };
  if (start?.kind === 'local') {
    const [date, clock] = start.value.split('T');
    // Compare local clocks only within their explicitly identical zone context.
    // The numeric UTC conversion is a sortable wall-clock ordinal, NOT an instant.
    return { date: evidence.activityDate, cohort: `1:local:${start.timeZone ?? 'unspecified'}`, time: Date.parse(`${date}T${clock}Z`) };
  }
  return { date: evidence.activityDate, cohort: '2:unknown', time: 0 };
}

/** History display only. Incomparable clock contexts are grouped deterministically;
 * unknown times follow known times. Storage anchors never supply a clock value. */
export function compareHistoryActivities(a: HistoryActivity, b: HistoryActivity): number {
  // Preserve the exact historical ordering, including DST folds, within its cohort.
  const ak = historyKey(a), bk = historyKey(b);
  return bk.date.localeCompare(ak.date) || ak.cohort.localeCompare(bk.cohort) || bk.time - ak.time || a.id.localeCompare(b.id);
}
