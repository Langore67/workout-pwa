import { db, type SetEntry } from '../../db';
import { uuid } from '../../utils';
import { inspectIfWorkoutContract } from './ifWorkoutContract';
import { resolvePerformedTrainingContract, validateTechniqueDesignation, type TechniqueDesignation } from '../sets/techniqueTrainingContract';
import { assertUsableResolution, canonicalTrainingExerciseId } from '../sets/persistedTrainingIntent';
import { addTrainingIntentSet, setOccurrenceTrainingIntent } from '../sets/trainingIntentRepository';
import { computeAndStorePRsForSession } from '../../prs';
import { parseV2Measurement, validateV2MeasurementBinding, v2LoadMeaning, type V2Measurement } from './ifWorkoutV2Measurements';
import { decideTrainingEligibility } from '../sets/techniqueTrainingContract';
import { captureTrainingIntentContext } from '../sets/persistedTrainingIntent';
import { resolvePRCandidate, ordinaryPRAwardCompatibility } from '../sets/personalRecordEligibility';
import { V2_ISOLATED_IMPORT_ENABLED } from './isolatedStructuredTrainingCapability';

/** Not advertised or connected to any recording UI. Never enable in a production
 * build before analytical intent integration AND PR safety have been accepted. */
export { V2_ISOLATED_IMPORT_ENABLED } from './isolatedStructuredTrainingCapability';
export type V2Step = { line: number; defaults: TechniqueDesignation } | {
  line: number; rawLine: string; measurement: V2Measurement; set: Pick<SetEntry, 'setType' | 'weight' | 'reps' | 'seconds' | 'distance' | 'distanceUnit' | 'rir' | 'notes'>; override?: TechniqueDesignation;
};
export type V2Exercise = { name: string; line: number; steps: V2Step[] };
export type V2Workout = { formatVersion: 2; session: string; date: string; start?: string; end?: string; notes?: string; exercises: V2Exercise[] };
export class V2ImportError extends Error {
  constructor(readonly line: number, message: string, exercise?: string) {
    super(`Line ${line}${exercise ? ` (${exercise})` : ''}: ${message}`);
    this.name = 'V2ImportError';
  }
}
const ordinary = (): TechniqueDesignation => ({ objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'unknown' } });
function designation(raw: unknown, line: number, exercise: string): TechniqueDesignation {
  const validated = validateTechniqueDesignation(raw);
  if (validated.state !== 'valid') throw new V2ImportError(line, validated.issues.map(i => i.message).join(' '), exercise);
  return validated.value!;
}

function setOverrideSuffix(tail: string, line: number, exercise: string): { tail: string; override?: TechniqueDesignation } {
  if (!/^\s*;/.test(tail)) return { tail };
  const intro = tail.match(/^\s*;\s*Intent:\s*/);
  const json = intro ? tail.slice(intro[0].length) : '';
  if (!json.startsWith('{')) throw new V2ImportError(line, 'Intent requires a JSON object.', exercise);
  let depth = 0, quoted = false, escaped = false;
  for (let index = 0; index < json.length; index++) {
    const char = json[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try { return { override: designation(JSON.parse(json.slice(0, index + 1)), line, exercise), tail: json.slice(index + 1) }; }
      catch (e) { throw new V2ImportError(line, (e as Error).message, exercise); }
    }
  }
  throw new V2ImportError(line, 'Malformed Intent JSON object.', exercise);
}

/** Strict V2 grammar, separate from permissive legacy parsers. Header validation
 * reuses the V1 calendar/clock contract; only its version token is substituted. */
export function parseIfWorkoutV2(text: string): V2Workout {
  const lines = text.replace(/\r/g, '').split('\n');
  const noteIndex = lines.findIndex(l => /^Session Notes:\s*$/i.test(l.trim()));
  const structuralText = (noteIndex < 0 ? lines : lines.slice(0, noteIndex)).join('\n');
  const versions = structuralText.split('\n').filter(l => /^Format Version\s*:/i.test(l.trim()));
  if (versions.length !== 1 || !/^Format Version\s*:\s*2\s*$/i.test(versions[0])) throw new V2ImportError(1, 'Expected exactly one Format Version: 2.');
  inspectIfWorkoutContract(structuralText.replace(/^Format Version\s*:\s*2\s*$/im, 'Format Version: 1'));
  const result: V2Workout = { formatVersion: 2, session: '', date: '', exercises: [] };
  const seen = new Set<string>();
  let exercise: V2Exercise | undefined;
  let defaults = ordinary();
  let inNotes = false;
  const notes: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index], value = raw.trim(), line = index + 1;
    if (inNotes) { notes.push(raw); continue; }
    if (!value || /^IF Workout$/i.test(value) || /^Format Version\s*:/i.test(value)) continue;
    if (/^Session Notes:\s*$/i.test(value)) { inNotes = true; continue; }
    const header = value.match(/^(Session|Date|Start|End):\s*(.+)$/i);
    if (header) {
      if (exercise) throw new V2ImportError(line, 'Session metadata must precede exercises.');
      const key = header[1].toLowerCase() as 'session' | 'date' | 'start' | 'end';
      if (seen.has(key)) throw new V2ImportError(line, `Duplicate ${key} field.`);
      seen.add(key); result[key] = header[2]; continue;
    }
    const directive = value.match(/^(Objective|Exposure|Execution):\s*(.*)$/i);
    if (directive) {
      if (!exercise) throw new V2ImportError(line, 'Directive requires an exercise occurrence.');
      const key = directive[1].toLowerCase(), input = directive[2];
      let patch: TechniqueDesignation;
      if (key === 'objective') patch = { objective: ({ Ordinary: 'ordinary', Technique: 'technique_development', Unspecified: 'unspecified' } as Record<string, TechniqueDesignation['objective']>)[input] ?? input as TechniqueDesignation['objective'] };
      else if (key === 'exposure') patch = { exposure: input as TechniqueDesignation['exposure'] };
      else {
        try { patch = { executionStandard: input === 'unknown' ? { kind: 'unknown' } : JSON.parse(input) }; }
        catch { throw new V2ImportError(line, 'Execution requires unknown or an explicit JSON reference.', exercise.name); }
      }
      defaults = designation({ ...defaults, ...patch }, line, exercise.name);
      const next = { line, defaults: structuredClone(defaults) };
      if (exercise.steps.some(s => 'set' in s)) exercise.steps.push(next);
      else exercise.steps = [next]; // No performed work exists yet; initial defaults are freely editable.
      continue;
    }
    const set = raw.trimStart().match(/^(warmup|work|drop|failure|practice|technique|corrective|mobility|diagnostic|rehab|conditioning|cardio|test)\s+(.+)$/i);
    if (set) {
      if (!exercise) throw new V2ImportError(line, 'Set requires an exercise occurrence.');
      const kind = set[1].toLowerCase();
      const split = set[2].search(/\s*;\s*Intent:|\|/);
      const measurementText = split < 0 ? set[2] : set[2].slice(0, split);
      let { tail, override } = setOverrideSuffix(split < 0 ? '' : set[2].slice(split), line, exercise.name);
      if (tail.trim() && !/^\s*\|/.test(tail)) throw new V2ImportError(line, 'Unexpected set suffix; use ; Intent: JSON or | raw notes.', exercise.name);
      const prefix: TechniqueDesignation | undefined = kind === 'practice' || kind === 'technique'
        ? { objective: 'technique_development', exposure: 'practice' }
        : ['corrective', 'mobility', 'diagnostic', 'rehab'].includes(kind) ? { exposure: 'control' }
          : kind === 'conditioning' || kind === 'cardio' ? { exposure: 'conditioning' } : kind === 'test' ? { exposure: 'test' } : undefined;
      if (prefix && override && Object.keys(prefix).some(k => k in override! && (override as Record<string, unknown>)[k] !== (prefix as Record<string, unknown>)[k])) throw new V2ImportError(line, 'Override conflicts with explicit set prefix.', exercise.name);
      override = prefix || override ? { ...prefix, ...override } : undefined;
      let measurement: V2Measurement;
      try { measurement = parseV2Measurement(measurementText); }
      catch (e) { throw new V2ImportError(line, (e as Error).message, exercise.name); }
      const notes = tail.trim() ? tail.replace(/^\s*\| ?/, '') : undefined;
      const storedNotes = [notes, measurement.perSide ? 'per-side' : undefined].filter(value => value !== undefined).join(' | ');
      const row: Extract<V2Step, { set: unknown }>['set'] = {
        setType: kind === 'warmup' ? 'warmup' : kind === 'drop' ? 'drop' : kind === 'failure' ? 'failure' : 'working',
        ...measurement.fields,
        ...(storedNotes ? { notes: storedNotes } : {}),
      };
      exercise.steps.push({ line, rawLine: raw, measurement, set: row, ...(override ? { override } : {}) }); continue;
    }
    // Unknown directive / malformed set MUST NOT turn into an exercise heading.
    if (value.includes(':') || /^(Objective|Exposure|Execution|warmup|work|drop|failure|practice|technique|corrective|mobility|conditioning|test|diagnostic|rehab|cardio|planned)\b/i.test(value) || value.startsWith('-')) throw new V2ImportError(line, 'Unsupported directive or malformed set.');
    const name = value;
    exercise = { name, line, steps: [{ line, defaults: ordinary() }] };
    result.exercises.push(exercise); defaults = ordinary();
  }
  if (!result.exercises.length || result.exercises.some(e => !e.steps.some(s => 'set' in s))) throw new V2ImportError(1, 'Each exercise must contain completed sets.');
  if (new Set(result.exercises.map(e => e.name.toLowerCase())).size !== result.exercises.length) throw new V2ImportError(1, 'Repeated exercise headings are unsupported; use prospective directives.');
  if (notes.length) result.notes = notes.join('\n');
  return result;
}

export type V2Binding = { exerciseIndex: number; trackId: string; exerciseId: string };
/** Read-only preview validates ALL bindings and effective classifications. No
 * catalog/track creation, name heuristics, cohort generation, or PR computation. */
export async function previewIfWorkoutV2(text: string, bindings: V2Binding[]) {
  const workout = parseIfWorkoutV2(text);
  if (bindings.length !== workout.exercises.length || new Set(bindings.map(b => b.exerciseIndex)).size !== bindings.length) throw new V2ImportError(1, 'Exactly one explicit binding per exercise is required.');
  const exercises = await db.exercises.toArray();
  const occurrences = [];
  for (let index = 0; index < workout.exercises.length; index++) {
    const exercise = workout.exercises[index], binding = bindings.find(b => b.exerciseIndex === index);
    const track = binding && await db.tracks.get(binding.trackId);
    if (!binding || !track || canonicalTrainingExerciseId(track, exercises) !== binding.exerciseId) throw new V2ImportError(exercise.line, 'Invalid canonical exercise/track binding.', exercise.name);
    let defaults = ordinary();
    const observations = [];
    for (const step of exercise.steps) {
      if ('defaults' in step) {
        defaults = step.defaults;
        try { assertUsableResolution(resolvePerformedTrainingContract({ exerciseId: binding.exerciseId, track, set: { setType: 'working' }, performedExercise: defaults })); }
        catch (e) { throw new V2ImportError(step.line, (e as Error).message, exercise.name); }
      }
      else {
        const canonicalExercise = exercises.find(e => e.id === binding.exerciseId)!;
        try { validateV2MeasurementBinding(step.measurement, track, canonicalExercise); }
        catch (e) { throw new V2ImportError(step.line, (e as Error).message, exercise.name); }
        const resolution = resolvePerformedTrainingContract({ exerciseId: binding.exerciseId, track, set: step.set, performedExercise: defaults, setOverride: step.override });
        try { assertUsableResolution(resolution); } catch (e) { throw new V2ImportError(step.line, (e as Error).message, exercise.name); }
        // Model the same completed context in memory to reuse PR eligibility.
        // This neither persists a set nor evaluates/proposes any PR record.
        const item = { id: 'v2-preview-' + index, sessionId: 'v2-preview', trackId: track.id, orderIndex: index, createdAt: 1,
          trainingIntent: { contractVersion: '1.0.0' as const, exerciseId: binding.exerciseId, designation: defaults } };
        const candidateSet: SetEntry = { ...step.set, id: 'v2-preview-set-' + step.line, sessionId: item.sessionId, trackId: track.id, createdAt: 1, completedAt: 1,
          trainingIntent: { contractVersion: '1.0.0', occurrenceId: item.id, ...(step.override ? { override: step.override } : {}) } };
        candidateSet.trainingIntent!.snapshot = { capturedAt: 1, operation: 'completion', context: captureTrainingIntentContext(candidateSet, item, track, binding.exerciseId) };
        const prCandidate = resolvePRCandidate({ set: candidateSet, track, exercises, sessionItems: [item] });
        observations.push({ line: step.line, rawLine: step.rawLine, measurement: step.measurement, fields: step.set,
          canonicalExerciseId: binding.exerciseId, trackId: track.id, trackingMode: track.trackingMode, metricMode: canonicalExercise.metricMode,
          loadMeaning: v2LoadMeaning(step.measurement, canonicalExercise), ...(v2LoadMeaning(step.measurement, canonicalExercise) === 'assistance' ? { assistanceMagnitude: Math.abs(step.set.weight!) } : {}),
          override: step.override, resolution, intentEligibility: decideTrainingEligibility(resolution), prCandidate,
          prCompatibility: ordinaryPRAwardCompatibility(prCandidate, []), recordComparison: 'not_evaluated_preview_read_only' as const });
      }
    }
    occurrences.push({ exercise, binding, observations });
  }
  return { workout, occurrences };
}

/** Internal isolated-test capability only. Public parsers keep rejecting V2.
 * Requires an explicit test call AND a build-time E2E capability; no preference,
 * URL parameter, storage flag or production UI can activate this path. */
export async function importIfWorkoutV2ForIsolatedTest(text: string, bindings: V2Binding[], capability: { isolatedTest: true }) {
  if (!V2_ISOLATED_IMPORT_ENABLED || capability?.isolatedTest !== true) throw new V2ImportError(1, 'Version 2 import is inactive pending analytical and PR safety integration.');
  return db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.trackPrs], async () => {
    const { workout, occurrences } = await previewIfWorkoutV2(text, bindings);
    const clock = (time = '12:00') => new Date(`${workout.date}T${time}:00`).getTime();
    const startedAt = clock(workout.start), endedAt = clock(workout.end ?? workout.start);
    if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt < startedAt) throw new V2ImportError(1, 'Invalid completed-session time range.');
    if ((await db.sessions.toArray()).some(s => !s.deletedAt && s.startedAt === startedAt && s.templateName === workout.session)) throw new V2ImportError(1, 'Duplicate session; import refused.');
    const sessionId = uuid();
    await db.sessions.add({ id: sessionId, templateName: workout.session, startedAt, endedAt, notes: workout.notes });
    let sequence = 0;
    for (const [index, occurrence] of occurrences.entries()) {
      const id = uuid(), trackId = occurrence.binding.trackId;
      await db.sessionItems.add({ id, sessionId, trackId, orderIndex: index, createdAt: startedAt });
      for (const step of occurrence.exercise.steps) {
        if ('defaults' in step) await setOccurrenceTrainingIntent(id, step.defaults);
        else await addTrainingIntentSet({ ...step.set, id: uuid(), sessionId, trackId, createdAt: startedAt + sequence++, completedAt: endedAt }, id, step.override);
      }
    }
    const prEvaluation = await computeAndStorePRsForSession(sessionId, { structuredWorkflow: 'v2Import' });
    await db.sessions.update(sessionId, { prsJson: JSON.stringify(prEvaluation.hits) });
    return { sessionId, setCount: sequence, prsComputed: true as const, prEvaluation };
  });
}
