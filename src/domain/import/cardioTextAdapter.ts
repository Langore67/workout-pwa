import { inspectIfWorkoutContract } from './ifWorkoutContract';
import { parseStructuredCardioMetrics } from '../../lib/cardio/cardioMetrics';
import { parseCardioActivityType } from '../../lib/cardio/cardioActivityType';
import { parseCardioIntent } from '../../lib/cardio/cardioIntent';
import { parseCardioFormat } from '../../lib/cardio/cardioFormat';
import { validateCanonicalCardioActivity } from '../../lib/cardio/validateCanonicalCardioActivity';
import type { CanonicalCardioActivity, CardioEstimate } from '../../lib/cardio/canonicalCardioActivity';
import type { ActivityFormatDetection } from './activityFormatDetection';

/** Evidence not expressible in the historical V1 grammar must be supplied
 * explicitly by the caller, never guessed from a provider name or note prose. */
export type CardioTextEvidence = { identityNamespace?: string; estimates?: CardioEstimate[] };

export function parseDedicatedCardio(detection: ActivityFormatDetection, evidence: CardioTextEvidence = {}) {
  if (detection.format !== 'cardio-v1' || detection.diagnostics.some(d => d.severity === 'error')) throw Error('A valid dedicated cardio declaration is required.');
  inspectIfWorkoutContract(detection.contractText);
  const parsed = parseStructuredCardioMetrics(detection.parserText);
  if (parsed.issues.length) throw Error(parsed.issues.join('\n'));
  const { source, provider: _normalizedProvider, providerWorkoutId: _trimmedId, ...measurements } = parsed.metrics ?? {};
  const metadata = detection.metadata;
  const noteLines = detection.parserText.split('\n');
  const noteIndex = noteLines.findIndex(line => /^(Session Notes|Start State|End Verdict|Carry Forward)\s*:/i.test(line.trim()));
  const notes = noteIndex < 0 ? '' : [noteLines[noteIndex].replace(/^\s*Session Notes\s*:\s?/i, ''), ...noteLines.slice(noteIndex + 1)].join('\n').replace(/^\n/, '');
  const provenanceSource = source ?? 'IronForge pasted activity';
  const candidate: CanonicalCardioActivity = {
    candidateVersion: '1.0', title: metadata.session, activityDate: metadata.date,
    ...(metadata['activity type'] ? { activityType: parseCardioActivityType(metadata['activity type']) } : {}),
    ...(metadata.intent ? { cardioIntent: parseCardioIntent(metadata.intent) } : {}),
    ...(metadata['cardio format'] ? { cardioFormat: parseCardioFormat(metadata['cardio format']) } : {}),
    ...(Object.keys(measurements).length ? { measurements } : {}),
    ...(metadata.start || metadata.end ? { timestamps: {
      ...(metadata.start ? { start: { kind: 'local' as const, value: `${metadata.date}T${metadata.start.padStart(5, '0')}:00` } } : {}),
      ...(metadata.end ? { end: { kind: 'local' as const, value: `${metadata.date}T${metadata.end.padStart(5, '0')}:00` } } : {}),
    } } : {}),
    ...(metadata.provider ? { identity: { provider: metadata.provider,
      ...(metadata['provider workout id'] !== undefined ? { providerWorkoutId: metadata['provider workout id'] } : {}),
      ...(evidence.identityNamespace !== undefined ? { namespace: evidence.identityNamespace } : {}),
    } } : {}),
    provenance: { method: 'text', source: provenanceSource },
    ...(evidence.estimates ? { estimates: structuredClone(evidence.estimates) } : {}),
    ...(notes.trim() ? { observations: [{ text: notes, confirmed: true as const, source: provenanceSource }] } : {}),
  };
  if (metadata['provider workout id'] !== undefined && !metadata.provider) throw Error('Provider Workout ID requires an explicit Provider; no provider is inferred from Source.');
  if (evidence.identityNamespace !== undefined && !metadata.provider) throw Error('Identity namespace requires an explicit Provider.');
  // Do not silently promote approximate zone notes to measured zone evidence.
  if (measurements.heartRateZones && /(?:approx|estimat|calculat|percent|%)/i.test(notes) &&
    measurements.heartRateZones.zones.some(zone => !evidence.estimates?.some(estimate => estimate.field === 'heartRateZoneSeconds' && estimate.zone === zone.zone))) {
    throw Error('Potentially estimated heart-rate zones require explicit per-zone estimate source and calculation basis.');
  }
  const validation = validateCanonicalCardioActivity(candidate);
  if (!validation.ok) throw Error(validation.diagnostics.map(d => d.message).join('\n'));
  return { candidate: validation.candidate, diagnostics: validation.diagnostics };
}
