import type { Exercise, SetEntry, Track } from '../../db';
import { normalizeTrackingMode } from '../trackingMode';
import { isBodyweightEffectiveLoadExerciseName, isExplicitlyAssistedBodyweightExerciseName } from '../../strength/Strength';
import { parseImportLoadToken } from './loadParsing';
import { distanceToMeters, durationToSeconds, durationTokenToSeconds } from './measurementUnits';

export type V2MeasurementFields = Pick<SetEntry, 'weight' | 'reps' | 'seconds' | 'distance' | 'distanceUnit' | 'rir'>;
export type V2Measurement = {
  family: 'repetitions' | 'duration' | 'distance';
  fields: V2MeasurementFields;
  loadToken?: string;
  inputUnit?: string;
  normalizedUnit: 'reps' | 's' | 'm';
  loadUnit?: 'lb';
  perSide: boolean;
};

/** Strict syntax adapter. Load and unit meaning belongs to the existing V1
 * converters; intent and analytical eligibility are deliberately absent here. */
export function parseV2Measurement(input: string): V2Measurement {
  let body = input.trim();
  const rirMatch = body.match(/\s*@\s*(\d+(?:\.\d+)?)$/);
  const rir = rirMatch ? Number(rirMatch[1]) : undefined;
  if (rirMatch) body = body.slice(0, rirMatch.index).trimEnd();
  if (body.includes('@') || (rir !== undefined && !Number.isFinite(rir))) throw new Error('RIR must be a finite nonnegative decimal.');
  const side = body.match(/\s*\/\s*side$/i);
  if (side) body = body.slice(0, side.index).trimEnd();
  const number = '\\d+(?:\\.\\d+)?';
  const loaded = body.match(new RegExp(`^(BW(?:\\s*[+-]\\s*${number})?|Bar|-?${number})\\s*x\\s*(.+)$`, 'i'));
  const loadToken = loaded?.[1];
  const load = loadToken ? parseImportLoadToken(loadToken) : undefined;
  if (loadToken && (!load || !Number.isFinite(load.weight))) throw new Error('Load must be finite.');
  let value = loaded ? loaded[2] : body;
  const fields: V2MeasurementFields = { ...(load ? { weight: load.weight } : {}), ...(rir === undefined ? {} : { rir }) };
  const result = (family: V2Measurement['family'], inputUnit?: string): V2Measurement => ({ family, fields,
    normalizedUnit: family === 'repetitions' ? 'reps' : family === 'duration' ? 's' : 'm',
    ...(loadToken ? { loadToken, loadUnit: 'lb' as const } : {}), ...(inputUnit ? { inputUnit } : {}), perSide: !!side });
  if (!loaded && /^duration\s+/i.test(value)) {
    const durationToken = value.replace(/^duration\s+/i, '');
    const seconds = durationTokenToSeconds(durationToken);
    if (!Number.isFinite(seconds) || Number(seconds) <= 0) throw new Error('Duration must normalize to positive finite seconds; use a supported unit or mm:ss / hh:mm:ss.');
    fields.seconds = seconds;
    return result('duration', durationToken.includes(':') ? 'clock' : durationToken.match(/[a-z]+$/i)?.[0].toLowerCase());
  }
  const measured = value.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)?$/i);
  if (!measured) throw new Error('Invalid measurement; use load x reps, duration, or distance with one supported unit.');
  const unit = measured[2]?.toLowerCase(), amount = Number(measured[1]);
  if (!Number.isFinite(amount)) throw new Error('Measurement must be finite.');
  if (!unit) {
    if (!loaded || !/^\d+$/.test(measured[1]) || !Number.isSafeInteger(amount) || amount <= 0) throw new Error('Repetitions require an explicit load or BW, x and a positive representable integer.');
    fields.reps = amount;
    return result('repetitions');
  }
  const seconds = durationToSeconds(measured[1], unit);
  if (seconds !== undefined) {
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Duration must normalize to positive finite seconds.');
    fields.seconds = seconds;
    return result('duration', unit);
  }
  const metres = distanceToMeters(measured[1], unit);
  if (!Number.isFinite(metres) || Number(metres) <= 0) throw new Error('Distance must be positive and finite; supported units are m, km and mi (including V1 long spellings).');
  fields.distance = metres;
  fields.distanceUnit = 'm';
  return result('distance', unit);
}

/** Validate the explicitly bound representation, never infer or rewrite a track.
 * Distance is Exercise.metricMode in this schema, not a new TrackingMode. */
export function validateV2MeasurementBinding(measurement: V2Measurement, track: Track, exercise: Exercise): void {
  const mode = normalizeTrackingMode(track.trackingMode), metric = exercise.metricMode;
  if (mode === 'unknown' || mode === 'checkbox' || mode === 'breaths') throw new Error(`Selected tracking mode ${track.trackingMode} has no supported numeric V2 measurement representation.`);
  if (measurement.family === 'repetitions' && (mode === 'timeSeconds' || (metric && metric !== 'reps'))) throw new Error('Repetition observation requires a repetition track and compatible exercise metric mode.');
  if (measurement.family === 'duration' && (mode !== 'timeSeconds' || (metric && metric !== 'time'))) throw new Error('Duration observation requires timeSeconds and a compatible exercise metric mode.');
  if (measurement.family === 'distance' && metric !== 'distance') throw new Error('Distance observation requires the explicitly bound exercise metricMode=distance; no exercise or track will be changed.');
  if (Number(measurement.fields.weight) < 0 && !isBodyweightEffectiveLoadExerciseName(exercise.name)) throw new Error('Negative load requires an existing bodyweight/assisted exercise measurement convention.');
}

export function v2LoadMeaning(measurement: Pick<V2Measurement, 'fields'>, exercise: Exercise) {
  if (measurement.fields.weight === undefined) return 'none' as const;
  if (isExplicitlyAssistedBodyweightExerciseName(exercise.name)) return 'assistance' as const;
  if (isBodyweightEffectiveLoadExerciseName(exercise.name)) return 'bodyweight_external_adjustment' as const;
  return 'external_load' as const;
}
