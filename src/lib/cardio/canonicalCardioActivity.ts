import type { CardioActivityType } from './cardioActivityType';
import type { CardioIntent } from './cardioIntent';
import type { CardioFormat } from './cardioFormat';
import type { CardioMetrics } from './cardioMetrics';

/** An ingestion candidate, not a Session or a provider response. No storage defaults. */
export type CanonicalCardioMeasurements = Omit<CardioMetrics, 'provider' | 'providerWorkoutId' | 'source'>;
export type CardioTimestampEvidence =
  | { kind: 'instant'; value: string; timeZone?: string }
  | { kind: 'local'; value: string; timeZone?: string };

export type CardioEstimatedField = 'distance' | 'activeDurationSeconds' | 'elapsedDurationSeconds'
  | 'durationSeconds' | 'avgHrBpm' | 'maxHrBpm' | 'elevationGain' | 'steps' | 'energyKcal';
export type CardioEstimate = {
  status: 'estimated';
  source: string;
  calculationBasis: string;
} & ({ field: CardioEstimatedField } | { field: 'heartRateZoneSeconds'; zone: number });

export type CardioValidationDiagnostic = {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
};

export type CanonicalCardioActivity = {
  candidateVersion: '1.0';
  title: string;
  activityDate: string;
  activityType?: CardioActivityType;
  cardioIntent?: CardioIntent;
  cardioFormat?: CardioFormat;
  measurements?: CanonicalCardioMeasurements;
  timestamps?: { start?: CardioTimestampEvidence; end?: CardioTimestampEvidence };
  /** A proposal only; never evidence, never used to fill timestamps or duration. */
  proposedStorageAnchor?: { epochMilliseconds: number; reason: 'missing_observed_start'; observed: false };
  identity?: { provider: string; providerWorkoutId?: string; namespace?: string };
  provenance: { method: 'text' | 'api' | 'manual'; source: string };
  estimates?: CardioEstimate[];
  observations?: { text: string; confirmed: true; source: string }[];
  /** Future adapters must carry unsupported/conflicting source evidence as errors. */
  inputDiagnostics?: CardioValidationDiagnostic[];
};

export type CardioValidationResult =
  | { ok: true; candidate: CanonicalCardioActivity; diagnostics: CardioValidationDiagnostic[]; distanceMeters?: number }
  | { ok: false; diagnostics: CardioValidationDiagnostic[] };
