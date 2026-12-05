import type { SetEntry } from '../db';

/** Presentation of recorded fields only: never infers load or fabricates reps. */
export function recordedSetMeasurements(set: Pick<SetEntry, 'weight' | 'reps' | 'seconds' | 'distance' | 'distanceUnit' | 'rir'>, mode?: string) {
  const parts = [set.weight === undefined ? 'Load not recorded' : `${set.weight} lb`];
  if (set.reps !== undefined) parts.push(`${set.reps} ${mode === 'breaths' ? 'breaths' : mode === 'checkbox' ? '(done flag)' : 'reps'}`);
  if (set.seconds !== undefined) parts.push(`${set.seconds} s`);
  if (set.distance !== undefined) parts.push(`${set.distance} ${set.distanceUnit ?? 'm'}`);
  if (set.rir !== undefined) parts.push(`@${set.rir} RIR`);
  return parts.join(' × ').replaceAll(' × @', ' · @');
}
