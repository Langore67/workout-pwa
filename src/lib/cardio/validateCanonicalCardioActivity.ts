import { CARDIO_ACTIVITY_TYPES } from './cardioActivityType';
import { CARDIO_INTENTS } from './cardioIntent';
import { CARDIO_FORMATS } from './cardioFormat';
import { validateCardioMetrics, cardioDistanceMeters, type CardioMetrics } from './cardioMetrics';
import type { CanonicalCardioActivity, CardioValidationDiagnostic, CardioValidationResult } from './canonicalCardioActivity';

type Row = Record<string, unknown>;
const numericFields = ['distance', 'activeDurationSeconds', 'elapsedDurationSeconds', 'durationSeconds',
  'avgHrBpm', 'maxHrBpm', 'elevationGain', 'steps', 'energyKcal'] as const;

function calendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Pure validation: no database, clock, browser, parser or provider dependency.
 * Runtime shape checks are intentional: future adapters may receive untyped data.
 * Success returns an independent copy; no inferred classifications or defaults.
 */
export function validateCanonicalCardioActivity(input: unknown): CardioValidationResult {
  const diagnostics: CardioValidationDiagnostic[] = [];
  const issue = (path: string, code: string, message: string, severity: 'error' | 'warning' = 'error') => {
    diagnostics.push({ severity, code, path, message });
  };
  function object(value: unknown, path: string, keys: readonly string[]): value is Row {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
      issue(path, 'invalid_object', 'Supply a plain object.'); return false;
    }
    for (const key of Object.keys(value)) if (!keys.includes(key)) {
      issue(path ? `${path}.${key}` : key, 'unsupported_field', 'Unsupported field; retain the source and correct or extend the adapter before importing.');
    }
    return true;
  }
  function text(value: unknown, path: string): value is string {
    if (typeof value !== 'string' || !value.trim()) { issue(path, 'invalid_text', 'Supply nonblank text; omit unknown optional values.'); return false; }
    return true;
  }
  function choice(value: unknown, path: string, values: readonly unknown[]) {
    if (value !== undefined && !values.includes(value)) issue(path, 'unsupported_value', `Use ${values.join(', ')}; omit unknown values. Canonical values are case-sensitive.`);
  }
  function array(value: unknown, path: string): value is unknown[] {
    if (!Array.isArray(value)) { issue(path, 'invalid_array', 'Supply an array.'); return false; }
    for (let index = 0; index < value.length; index++) if (!(index in value)) {
      issue(`${path}.${index}`, 'invalid_array', 'Sparse arrays are unsupported; supply every entry.'); return false;
    }
    return true;
  }
  if (!object(input, '', ['candidateVersion', 'title', 'activityDate', 'activityType', 'cardioIntent', 'cardioFormat', 'measurements',
    'timestamps', 'proposedStorageAnchor', 'identity', 'provenance', 'estimates', 'observations', 'inputDiagnostics'])) return { ok: false, diagnostics };
  if (input.candidateVersion !== '1.0') issue('candidateVersion', 'unsupported_version', 'Use canonical candidateVersion 1.0.');
  text(input.title, 'title');
  if (typeof input.activityDate !== 'string' || !calendarDate(input.activityDate)) issue('activityDate', 'invalid_date', 'Supply the confirmed activity date as YYYY-MM-DD.');
  choice(input.activityType, 'activityType', CARDIO_ACTIVITY_TYPES);
  choice(input.cardioIntent, 'cardioIntent', CARDIO_INTENTS);
  choice(input.cardioFormat, 'cardioFormat', CARDIO_FORMATS);
  if (object(input.provenance, 'provenance', ['method', 'source'])) {
    if (!['text', 'api', 'manual'].includes(input.provenance.method as string)) issue('provenance.method', 'unsupported_value', 'Use text, api or manual.');
    text(input.provenance.source, 'provenance.source');
  }
  if (input.identity !== undefined && object(input.identity, 'identity', ['provider', 'providerWorkoutId', 'namespace'])) {
    text(input.identity.provider, 'identity.provider');
    for (const key of ['providerWorkoutId', 'namespace']) if (input.identity[key] !== undefined) text(input.identity[key], `identity.${key}`);
    // IDs and namespaces are opaque. No trimming, case-folding, aliasing or lookup.
  }

  let measurements: Row | undefined;
  let distanceMeters: number | undefined;
  if (input.measurements !== undefined && object(input.measurements, 'measurements', [...numericFields,
    'distanceUnit', 'elevationUnit', 'routeId', 'routeName', 'stepsSource', 'heartRateZones'])) {
    measurements = input.measurements;
    const before = diagnostics.length;
    for (const key of numericFields) if (measurements[key] !== undefined && (typeof measurements[key] !== 'number' || !Number.isFinite(measurements[key]))) {
      issue(`measurements.${key}`, 'invalid_number', 'Supply a finite number; omit unknown values.');
    }
    for (const key of ['routeId', 'routeName']) if (measurements[key] !== undefined) text(measurements[key], `measurements.${key}`);
    if (measurements.steps !== undefined && !Number.isSafeInteger(measurements.steps)) issue('measurements.steps', 'invalid_number', 'Steps must be a safely representable whole number.');
    choice(measurements.distanceUnit, 'measurements.distanceUnit', ['mi', 'km']);
    choice(measurements.elevationUnit, 'measurements.elevationUnit', ['ft', 'm']);
    choice(measurements.stepsSource, 'measurements.stepsSource', ['recorded', 'estimated']);
    for (const [unit, value] of [['distanceUnit', 'distance'], ['elevationUnit', 'elevationGain']]) {
      if (measurements[unit] !== undefined && measurements[value] === undefined) issue(`measurements.${unit}`, 'missing_measurement', `Supply ${value} or omit its unit.`);
    }
    if (measurements.heartRateZones !== undefined && object(measurements.heartRateZones, 'measurements.heartRateZones', ['source', 'zones'])) {
      const zones = measurements.heartRateZones;
      if (zones.source !== undefined) text(zones.source, 'measurements.heartRateZones.source');
      if (array(zones.zones, 'measurements.heartRateZones.zones')) zones.zones.forEach((zone, index) => {
        const path = `measurements.heartRateZones.zones.${index}`;
        if (object(zone, path, ['zone', 'seconds'])) for (const key of ['zone', 'seconds']) {
          if (typeof zone[key] !== 'number' || !Number.isFinite(zone[key])) issue(`${path}.${key}`, 'invalid_number', 'Supply a finite number.');
        }
        if (zone && typeof zone === 'object' && 'zone' in zone && !Number.isSafeInteger(zone.zone)) issue(`${path}.zone`, 'invalid_number', 'Zone numbers must be safely representable whole numbers.');
      });
    }
    if (diagnostics.length === before) {
      const result = validateCardioMetrics(measurements as CardioMetrics);
      if (!result.ok) for (const message of result.issues) issue('measurements', 'invalid_measurement', message);
      else {
        // Reuse the existing conversion only for a derived view; preserve source units/precision.
        distanceMeters = cardioDistanceMeters(result.value);
        if (distanceMeters !== undefined && !Number.isFinite(distanceMeters)) issue('measurements.distance', 'conversion_overflow', 'Distance is too large to convert safely.');
      }
    }
    if (typeof measurements.activeDurationSeconds === 'number' && typeof measurements.elapsedDurationSeconds === 'number' &&
      measurements.activeDurationSeconds > measurements.elapsedDurationSeconds) {
      issue('measurements.activeDurationSeconds', 'duration_conflict', 'Active duration exceeds elapsed duration. Reconcile the source; neither value was changed.');
    }
  }

  // Compare absolute instants at up to nanosecond precision without rounding the source.
  function timestamp(value: unknown, path: string): bigint | undefined {
    if (!object(value, path, ['kind', 'value', 'timeZone'])) return;
    if (value.kind !== 'instant' && value.kind !== 'local') { issue(`${path}.kind`, 'unsupported_value', 'Use instant or local.'); return; }
    if (typeof value.value !== 'string') { issue(`${path}.value`, 'invalid_timestamp', 'Supply an ISO date-time string.'); return; }
    const match = value.value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})?$/);
    if (!match || !calendarDate(match[1]) || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4]) > 59 ||
      (match[6] && match[6] !== 'Z' && (Number(match[6].slice(1, 3)) > 23 || Number(match[6].slice(4)) > 59))) {
      issue(`${path}.value`, 'invalid_timestamp', 'Use a valid ISO date-time with seconds and optional fractional seconds.'); return;
    }
    if (value.timeZone !== undefined && text(value.timeZone, `${path}.timeZone`)) {
      try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }); }
      catch { issue(`${path}.timeZone`, 'invalid_time_zone', 'Supply a supported time-zone identifier or omit unknown zone information.'); }
    }
    if (value.kind === 'local') {
      if (match[6]) issue(`${path}.value`, 'timestamp_kind_conflict', 'Local evidence must not include an offset; use instant for offset-bearing evidence.');
      issue(path, 'local_timestamp_unresolved', 'Local clock evidence is retained without inventing an offset or resolving daylight-saving ambiguity.', 'warning');
      return;
    }
    if (value.timeZone !== undefined) issue(`${path}.timeZone`, 'zone_context_not_reconciled', 'Source zone context is retained; the explicit offset determines the instant. Zone/offset agreement is not resolved here.', 'warning');
    if (!match[6]) { issue(`${path}.value`, 'missing_offset', 'Instant evidence requires Z or an explicit offset.'); return; }
    const seconds = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}${match[6]}`);
    if (!Number.isFinite(seconds)) { issue(`${path}.value`, 'invalid_timestamp', 'The instant is outside the supported date range.'); return; }
    return BigInt(seconds) * 1_000_000n + BigInt((match[5] ?? '').padEnd(9, '0'));
  }
  if (input.timestamps !== undefined && object(input.timestamps, 'timestamps', ['start', 'end'])) {
    const start = input.timestamps.start === undefined ? undefined : timestamp(input.timestamps.start, 'timestamps.start');
    const end = input.timestamps.end === undefined ? undefined : timestamp(input.timestamps.end, 'timestamps.end');
    if (start !== undefined && end !== undefined && end < start) issue('timestamps.end', 'timestamp_order', 'Observed end precedes observed start. Correct the source timestamps.');
  }
  if (input.proposedStorageAnchor !== undefined && object(input.proposedStorageAnchor, 'proposedStorageAnchor', ['epochMilliseconds', 'reason', 'observed'])) {
    const anchor = input.proposedStorageAnchor;
    if (typeof anchor.epochMilliseconds !== 'number' || !Number.isSafeInteger(anchor.epochMilliseconds) || Math.abs(anchor.epochMilliseconds) > 8.64e15) issue('proposedStorageAnchor.epochMilliseconds', 'invalid_anchor', 'Supply a representable integer epoch millisecond value.');
    if (anchor.reason !== 'missing_observed_start' || anchor.observed !== false) issue('proposedStorageAnchor', 'invalid_anchor', 'An anchor must explicitly be unobserved with reason missing_observed_start.');
    if (input.timestamps && typeof input.timestamps === 'object' && 'start' in input.timestamps && input.timestamps.start !== undefined) issue('proposedStorageAnchor', 'anchor_conflict', 'A missing-start anchor cannot accompany observed start evidence.');
    issue('proposedStorageAnchor', 'storage_proposal_only', 'Storage proposal retained separately; it is not an observed timestamp or duration and has not been saved.', 'warning');
  }

  const estimateKeys = new Set<string>();
  if (input.estimates !== undefined && array(input.estimates, 'estimates')) input.estimates.forEach((estimate, index) => {
    const path = `estimates.${index}`;
    if (!object(estimate, path, ['field', 'zone', 'status', 'source', 'calculationBasis'])) return;
    if (estimate.status !== 'estimated') issue(`${path}.status`, 'invalid_estimate', 'Explicitly mark status as estimated.');
    text(estimate.source, `${path}.source`);
    text(estimate.calculationBasis, `${path}.calculationBasis`);
    let key = String(estimate.field);
    if (estimate.field === 'heartRateZoneSeconds') {
      key += `:${estimate.zone}`;
      const zones = measurements?.heartRateZones as { zones?: { zone: number }[] } | undefined;
      if (!Number.isInteger(estimate.zone) || !Array.isArray(zones?.zones) || !zones.zones.some(z => z?.zone === estimate.zone)) issue(path, 'orphan_estimate', 'Reference an existing heart-rate zone by its zone number.');
    } else {
      if (!(numericFields as readonly unknown[]).includes(estimate.field)) issue(`${path}.field`, 'unsupported_field', 'Reference a supported numeric measurement or heartRateZoneSeconds.');
      else if (measurements?.[estimate.field as string] === undefined) issue(path, 'orphan_estimate', 'An estimate requires its measurement; no value is inferred.');
      if (estimate.zone !== undefined) issue(`${path}.zone`, 'invalid_estimate', 'Only heart-rate zone estimates accept zone.');
    }
    if (estimateKeys.has(key)) issue(path, 'duplicate_estimate', 'Keep one provenance record per estimated measurement.');
    estimateKeys.add(key);
  });
  if (measurements?.stepsSource === 'estimated' && !estimateKeys.has('steps')) issue('estimates', 'missing_estimate_provenance', 'Estimated steps require explicit status, source and calculation basis.');
  if (measurements?.stepsSource === 'recorded' && estimateKeys.has('steps')) issue('measurements.stepsSource', 'estimate_conflict', 'Recorded steps conflict with an explicit steps estimate.');
  if (measurements?.energyKcal !== undefined && !estimateKeys.has('energyKcal')) issue('estimates', 'missing_estimate_provenance', 'Device/provider energy is an estimate; supply explicit status, source and calculation basis.');
  if (input.observations !== undefined && array(input.observations, 'observations')) input.observations.forEach((observation, index) => {
    const path = `observations.${index}`;
    if (!object(observation, path, ['text', 'source', 'confirmed'])) return;
    text(observation.text, `${path}.text`); text(observation.source, `${path}.source`);
    if (observation.confirmed !== true) issue(`${path}.confirmed`, 'unconfirmed_observation', 'Retain only confirmed qualitative observations.');
  });
  if (input.inputDiagnostics !== undefined && array(input.inputDiagnostics, 'inputDiagnostics')) input.inputDiagnostics.forEach((diagnostic, index) => {
    const path = `inputDiagnostics.${index}`;
    if (!object(diagnostic, path, ['severity', 'code', 'path', 'message'])) return;
    const before = diagnostics.length;
    if (diagnostic.severity !== 'error' && diagnostic.severity !== 'warning') issue(`${path}.severity`, 'invalid_diagnostic', 'Use error or warning.');
    for (const key of ['code', 'path', 'message']) text(diagnostic[key], `${path}.${key}`);
    if (diagnostics.length === before) diagnostics.push({ ...diagnostic } as CardioValidationDiagnostic);
  });
  if (diagnostics.some(d => d.severity === 'error')) return { ok: false, diagnostics };
  return { ok: true, candidate: structuredClone(input) as CanonicalCardioActivity, diagnostics,
    ...(distanceMeters === undefined ? {} : { distanceMeters }) };
}
