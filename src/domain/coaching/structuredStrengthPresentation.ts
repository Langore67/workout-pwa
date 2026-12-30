import type { CoachExportMetrics } from '../../lib/coachExport/types';

/** Presentation of existing canonical assessments.
 * No new risk threshold or aggregate-to-capability inference. */
export function structuredPreservationPresentation(metrics: Pick<CoachExportMetrics, 'leanPreservation' | 'comparableStrengthAssessment'>) {
  const comparable = metrics.comparableStrengthAssessment;
  const lean = metrics.leanPreservation;
  const direct = comparable?.state === 'maintained' || comparable?.state === 'improving';
  const state = lean?.status === 'Poor' ? 'red' : lean?.status === 'Strong' && direct ? 'green' : direct || comparable?.state === 'declining' ? 'yellow' : 'partial';
  return {
    canonicalPreservationContext: true,
    state: state as 'red' | 'green' | 'yellow' | 'partial',
    title: lean?.status === 'Poor' ? 'At Risk' : lean?.status === 'Strong' && direct ? 'Preserved' : direct || comparable?.state === 'declining' ? 'Monitor' : 'Insufficient Comparable Evidence',
    note: [
      `Comparable strength: ${(comparable?.state ?? 'insufficient_comparable_evidence').replaceAll('_', ' ')}.`,
      `Lean Preservation: ${lean?.status ?? 'unavailable'}.`,
      'Aggregate Strength Signal direction alone does not establish strength loss, improvement or preservation.',
      ...(lean?.evidence.negative ?? []),
    ].join(' '),
    badCut: false,
    badCutNote: undefined,
    confidenceLabel: lean?.confidence,
    confidenceScore: undefined,
  };
}

/** Apply shared preservation results without changing MPS measurements or its
 * legacy warning outside an explicitly active fat-loss strategy. */
export function applyCanonicalPreservationPresentation<T extends { badCut: boolean; badCutNote?: string }>(
  model: T,
  metrics: Pick<CoachExportMetrics, 'coachingContext' | 'leanPreservation' | 'comparableStrengthAssessment'>
) {
  const presentation = structuredPreservationPresentation(metrics);
  return {
    ...model,
    ...presentation,
    badCut: metrics.coachingContext?.bodyCompositionInterpretation === 'fat_loss' && model.badCut,
    badCutNote: metrics.coachingContext?.bodyCompositionInterpretation === 'fat_loss' ? model.badCutNote : undefined,
  };
}
