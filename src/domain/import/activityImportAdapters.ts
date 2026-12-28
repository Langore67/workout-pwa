import { detectActivityFormat, type ActivityFormatDetection, type ActivityImportDiagnostic } from './activityFormatDetection';
import { parseDedicatedCardio, type CardioTextEvidence } from './cardioTextAdapter';
import { prepareCardioImport, commitCardioImport, type CardioImportReview } from '../../lib/cardio/cardioImport';
import { parseIfWorkoutV2, previewIfWorkoutV2, importIfWorkoutV2ForIsolatedTest, type V2Binding } from './ifWorkoutV2';
import { V2_ISOLATED_IMPORT_ENABLED } from './isolatedStructuredTrainingCapability';
import { db } from '../../db';
import { uuid } from '../../utils';
import type { ParsedWorkout, PreviewSummary } from './legacyWorkoutImport';
import { parseStructuredCardioMetrics } from '../../lib/cardio/cardioMetrics';
import { parseCardioActivityType } from '../../lib/cardio/cardioActivityType';
import { parseCardioIntent } from '../../lib/cardio/cardioIntent';
import { parseCardioFormat } from '../../lib/cardio/cardioFormat';
import { validateMesocycleDocument, validateMesocycleBindings, resolveMesocycleExerciseReferences, mesocycleFingerprint, type MesocyclePlanDocument, type MesocycleIssue } from '../mesocycle/contract';
import { previewMesocyclePrescriptions } from '../mesocycle/persistence';
import { associateImportedWorkoutWithOccurrence } from '../mesocycle/associateImportedWorkout';

export type ActivityImportOptions = {
  bindings?: V2Binding[];
  cardioEvidence?: CardioTextEvidence;
  selectedExistingByName?: Record<string, string>;
  rememberAliasByName?: Record<string, boolean>;
  mesocycleExerciseChoices?: Record<string, string>;
  selectedMesocycleOccurrenceId?: string;
};
export type ActivityPreview =
  | { kind: 'mesocycle'; document: MesocyclePlanDocument; issues: MesocycleIssue[]; duplicate: boolean; conflict?: string; fingerprint: string; resolvedPrescriptions: ReturnType<typeof previewMesocyclePrescriptions> }
  | { kind: 'cardio-v1'; review: CardioImportReview }
  | { kind: 'v2'; parsed: ReturnType<typeof parseIfWorkoutV2>; bound?: Awaited<ReturnType<typeof previewIfWorkoutV2>> }
  | { kind: 'v1' | 'legacy'; parsed: ParsedWorkout; review: PreviewSummary };
export type PreparedActivityImport = {
  id: string; detection: ActivityFormatDetection; diagnostics: ActivityImportDiagnostic[];
  preview?: ActivityPreview; canCommit: boolean;
  confirmationRequirements: string[];
};
export type ActivityImportConfirmation = {
  confirmed: true; preparationId: string;
  acknowledgedDuplicateSessionIds?: string[];
  acceptPossibleExerciseDuplicates?: boolean;
};
type Ticket = { snapshot: string; options: ActivityImportOptions; databaseRevision?: string };
const tickets = new WeakMap<PreparedActivityImport, Ticket>();
const errors = (diagnostics: ActivityImportDiagnostic[]) => diagnostics.some(d => d.severity === 'error');
// V1 remains non-atomic. A read-only coherent snapshot detects stale reviews,
// but does not pretend to close its existing check/write race window.
const databaseRevision = () => db.transaction('r', db.tables, async () => JSON.stringify(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()]))));

/** Parse exactly the detected format. A disabled V2 is never dispatched elsewhere. */
export async function parseActivityImport(text: string, options: ActivityImportOptions = {}) {
  const detection = detectActivityFormat(text);
  if (errors(detection.diagnostics)) return { detection };
  if (detection.format === 'mesocycle') {
    const parsed = validateMesocycleDocument(JSON.parse(detection.parserText));
    if (!parsed.document) return { detection, mesocycleIssues: parsed.issues };
    return { detection, mesocycle: parsed.document, mesocycleIssues: parsed.issues };
  }
  if (detection.format === 'v2') {
    if (!V2_ISOLATED_IMPORT_ENABLED) return { detection, unavailable: 'V2 workout import is unavailable because structured training is disabled.' };
    return { detection, v2: parseIfWorkoutV2(detection.parserText) };
  }
  if (detection.format === 'cardio-v1') return { detection, cardio: parseDedicatedCardio(detection, options.cardioEvidence) };
  if (detection.format === 'v1' || detection.format === 'legacy') {
    // The unversioned parser intentionally tolerates malformed metadata. The new
    // adapter must surface unsupported evidence instead of silently losing it.
    const metrics = parseStructuredCardioMetrics(detection.parserText);
    if (metrics.issues.length) throw Error(metrics.issues.join('\n'));
    for (const [key, parse] of [['activity type', parseCardioActivityType], ['intent', parseCardioIntent], ['cardio format', parseCardioFormat]] as const) {
      if (detection.metadata[key] !== undefined && !parse(detection.metadata[key])) throw Error(`Invalid ${key}. Use a supported value or omit unknown classification.`);
    }
    const { parseWorkoutText } = await import('./legacyWorkoutImport');
    return { detection, legacy: parseWorkoutText(detection.parserText, detection.contractText) };
  }
  return { detection };
}
export async function prepareActivityImport(text: string, options: ActivityImportOptions = {}): Promise<PreparedActivityImport> {
  const safeOptions = structuredClone(options);
  const prepared: PreparedActivityImport = { id: uuid(), detection: detectActivityFormat(text), diagnostics: [], canCommit: false, confirmationRequirements: ['Confirm the detected activity format and completed results.'] };
  prepared.diagnostics = [...prepared.detection.diagnostics];
  let revision: string | undefined;
  try {
    // Snapshot before reads: concurrent mutations make this review stale, not writable.
    if (prepared.detection.format === 'v1' || prepared.detection.format === 'legacy') revision = await databaseRevision();
    const parsed = await parseActivityImport(text, safeOptions);
    if (safeOptions.selectedMesocycleOccurrenceId) {
      if (prepared.detection.format !== 'v2') throw new Error('Only a completed V2 strength workout can be linked to a planned occurrence.');
      await assertOccurrenceAvailable(safeOptions.selectedMesocycleOccurrenceId);
    }
    if (prepared.detection.format === 'mesocycle') {
      const issues = parsed.mesocycleIssues ?? [];
      if (parsed.mesocycle) {
        const [exercises, tracks] = await Promise.all([db.exercises.toArray(), db.tracks.toArray()]);
        const references = resolveMesocycleExerciseReferences(parsed.mesocycle, { exercises, tracks }, safeOptions.mesocycleExerciseChoices);
        const document = references.document;
        issues.push(...references.issues, ...validateMesocycleBindings(document, { exercises, tracks }));
        const fingerprint = await mesocycleFingerprint(document);
        const existing = await db.mesocycles.where('sourceId').equals(document.mesocycle.sourceId).first();
        const [sameContent, sourceRevisions] = await Promise.all([db.mesocycleRevisions.where('contentFingerprint').equals(fingerprint).first(), existing ? db.mesocycleRevisions.where('mesocycleId').equals(existing.id).toArray() : []]);
        const duplicate = !!sameContent;
        const sourceConflict = sourceRevisions.some(row => row.sourceRevisionId === document.mesocycle.revision.sourceRevisionId);
        const stale = sourceRevisions.length > 0 && document.mesocycle.revision.number <= Math.max(...sourceRevisions.map(row => row.revisionNumber));
        const conflict = sourceConflict ? 'This source revision ID is already used with different content.' : stale ? 'This source revision number is stale; import a higher revision.' : undefined;
        const resolvedPrescriptions = previewMesocyclePrescriptions(document, exercises, tracks);
        prepared.preview = { kind: 'mesocycle', document, issues, duplicate, ...(conflict ? { conflict } : {}), fingerprint, resolvedPrescriptions };
        prepared.diagnostics.push(...issues);
        prepared.canCommit = !duplicate && !conflict && !issues.some(issue => issue.severity === 'error');
        if (duplicate) prepared.diagnostics.push({ severity: 'error', code: 'duplicate_mesocycle', message: 'This exact source revision and content were already imported.' });
        if (conflict) prepared.diagnostics.push({ severity: 'error', code: 'mesocycle_revision_conflict', message: conflict });
        prepared.confirmationRequirements = ['Confirm the mesocycle calendar, bindings and prescriptions shown in this preview.'];
      } else prepared.diagnostics.push(...issues);
    }
    if (parsed.unavailable) prepared.diagnostics.push({ severity: 'error', code: 'v2_unavailable', message: parsed.unavailable });
    if (parsed.cardio) {
      const review = await prepareCardioImport(parsed.cardio.candidate);
      prepared.preview = { kind: 'cardio-v1', review };
      prepared.diagnostics.push(...review.diagnostics);
      prepared.canCommit = review.canCommit;
      prepared.confirmationRequirements.push(...review.duplicates.map(d => `Review possible duplicate ${d.sessionId}: ${d.reasons.join(' ')}`));
    } else if (parsed.v2) {
      const bound = safeOptions.bindings ? await previewIfWorkoutV2(prepared.detection.parserText, safeOptions.bindings) : undefined;
      prepared.preview = { kind: 'v2', parsed: parsed.v2, ...(bound ? { bound } : {}) };
      prepared.canCommit = !!bound;
      if (!bound) prepared.confirmationRequirements.push('Bind every exercise to an existing canonical exercise and compatible track, then prepare again.');
    } else if (parsed.legacy) {
      const { buildLegacyWorkoutPreview } = await import('./legacyWorkoutImport');
      const review = await buildLegacyWorkoutPreview(parsed.legacy);
      prepared.preview = { kind: prepared.detection.format as 'v1' | 'legacy', parsed: parsed.legacy, review };
      prepared.diagnostics.push(...parsed.legacy.warnings.map(message => ({ severity: 'warning' as const, code: 'legacy_warning', message })));
      if (parsed.legacy.failedLines.length || parsed.legacy.exercises.some(ex => !ex.sets.length) || !review.setCount || !/^\d{4}-\d{2}-\d{2}$/.test(parsed.legacy.date) || !Number.isFinite(Date.parse(parsed.legacy.date))) {
        prepared.diagnostics.push({ severity: 'error', code: 'invalid_legacy_workout', message: 'No complete supported workout, or unparsed content. Correct the highlighted exercise/set input before importing.' });
      }
      // Choices are explicit and must refer to live canonical exercises.
      for (const [name, id] of Object.entries(safeOptions.selectedExistingByName ?? {})) {
        const exercise = await db.exercises.get(id);
        if (!parsed.legacy.exercises.some(ex => ex.exercise === name) || !exercise || exercise.mergedIntoExerciseId || exercise.archivedAt) throw Error('Invalid existing exercise choice.');
      }
      prepared.canCommit = true;
      if (review.duplicateSessionFound) prepared.confirmationRequirements.push(`Confirm intentional duplicate session ${review.duplicateSessionId}.`);
      if (review.reviewExerciseNames.length) prepared.confirmationRequirements.push('Resolve possible exercise duplicates or explicitly confirm creating independent exercises.');
    }
  } catch (error) { prepared.diagnostics.push({ severity: 'error', code: 'parse_or_validation_error', message: (error as Error).message }); }
  prepared.canCommit &&= !errors(prepared.diagnostics);
  tickets.set(prepared, { snapshot: JSON.stringify(prepared), options: safeOptions, databaseRevision: revision });
  return prepared;
}
export async function commitActivityImport(prepared: PreparedActivityImport, confirmation: ActivityImportConfirmation) {
  const ticket = tickets.get(prepared);
  if (!ticket || ticket.snapshot !== JSON.stringify(prepared) || confirmation?.confirmed !== true || confirmation.preparationId !== prepared.id || !prepared.canCommit || !prepared.preview) throw Error('Confirm an unchanged, valid preparation before importing.');
  tickets.delete(prepared); // Single use, including failures; never automatically retry writes.
  const preview = prepared.preview;
  if (preview.kind === 'mesocycle') {
    const { commitMesocycleImport } = await import('../mesocycle/persistence');
    return commitMesocycleImport(preview.document, preview.fingerprint);
  }
  if (preview.kind === 'cardio-v1') return commitCardioImport(preview.review, {
    confirmed: true, reviewId: preview.review.reviewId, revision: preview.review.revision,
    acknowledgedDuplicateSessionIds: confirmation.acknowledgedDuplicateSessionIds ?? [],
  });
  if (preview.kind === 'v2') {
    if (!V2_ISOLATED_IMPORT_ENABLED) throw Error('V2 workout import is unavailable.');
    const occurrenceId = ticket.options.selectedMesocycleOccurrenceId;
    if (!occurrenceId) return importIfWorkoutV2ForIsolatedTest(prepared.detection.parserText, ticket.options.bindings!, { isolatedTest: true });
    // Import and retrospective association share one IndexedDB transaction.
    // A stale occurrence or duplicate conflict rolls back the entire V2 write.
    return db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.trackPrs,
      db.mesocycles, db.mesocycleRevisions, db.mesocycleWorkoutDefinitions, db.mesocycleOccurrences], async () => {
      await assertOccurrenceAvailable(occurrenceId);
      const result = await importIfWorkoutV2ForIsolatedTest(prepared.detection.parserText, ticket.options.bindings!, { isolatedTest: true });
      await associateImportedWorkoutWithOccurrence(result.sessionId, occurrenceId);
      return result;
    });
  }
  if (ticket.databaseRevision !== await databaseRevision()) throw Error('Database changed since preparation. Prepare and confirm again.');
  const duplicates = preview.review.duplicateSessionId ? [preview.review.duplicateSessionId] : [];
  if (JSON.stringify([...(confirmation.acknowledgedDuplicateSessionIds ?? [])].sort()) !== JSON.stringify(duplicates.sort())) throw Error('Explicitly review the possible duplicate session before importing.');
  const unresolved = preview.review.reviewExerciseNames.filter(name => !ticket.options.selectedExistingByName?.[name]);
  if (unresolved.length && confirmation.acceptPossibleExerciseDuplicates !== true) throw Error('Review possible exercise duplicates before importing.');
  const { persistLegacyWorkout } = await import('./legacyWorkoutImport');
  let status = '';
  const result = await persistLegacyWorkout({ parsed: preview.parsed, preview: preview.review, dryRun: false,
    duplicateAcknowledged: duplicates.length > 0, unresolvedReviewNames: unresolved, reviewAcknowledged: confirmation.acceptPossibleExerciseDuplicates === true,
    selectedExistingByName: ticket.options.selectedExistingByName ?? {}, rememberAliasByName: ticket.options.rememberAliasByName ?? {},
    setStatus: value => { status = value; }, setLastImport: () => {},
  });
  if (!result) throw Error(status || 'Legacy import did not complete.');
  return { sessionId: result.sessionIds[0] };
}

async function assertOccurrenceAvailable(occurrenceId: string) {
  const occurrence = await db.mesocycleOccurrences.get(occurrenceId);
  if (!occurrence || occurrence.sessionId || !['scheduled', 'retired'].includes(occurrence.status)) {
    throw new Error('The selected planned occurrence is already started, completed, skipped, or unavailable.');
  }
  const plan = await db.mesocycles.get(occurrence.mesocycleId);
  if (!plan || plan.status === 'draft') throw new Error('A draft mesocycle occurrence cannot be associated with completed workout history.');
  if (await db.sessions.where('plannedOccurrenceId').equals(occurrenceId).first()) {
    throw new Error('A workout is already linked to that planned occurrence.');
  }
}
