import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import ts from 'typescript';

const dir = process.env.IRONFORGE_I7E22_DIRECTORY ?? path.join(os.tmpdir(), 'ironforge-i7e22a-review');
const prior = path.join(os.tmpdir(), 'ironforge-i7e22-review');
fs.mkdirSync(dir, { recursive: true });
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
// Execute the actual TS modules; only their existing Vite capability dependency
// is stubbed in this pure Node serialization harness. Browser gates are separate.
function moduleAt(file) {
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', js)(id => {
    if (id.includes('isolatedStructuredTrainingCapability')) return { V2_ISOLATED_IMPORT_ENABLED: true };
    if (id.includes('ironForgeFormattingHelp')) return { IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS: 'unused isolated branch' };
    throw Error(`Unexpected harness dependency ${id}`);
  }, module, module.exports);
  return module.exports;
}
const beforeFormat = moduleAt(path.join(dir, 'formatter-before.ts')).formatStructuredTrainingEvidence;
const beforeDecode = moduleAt(path.join(dir, 'decoder-before.ts')).decodeStructuredTrainingEvidence;
const afterFormat = moduleAt('src/lib/coachReport/formatStructuredTrainingEvidence.ts').formatStructuredTrainingEvidence;
const afterDecode = moduleAt('tests/helpers/decodeStructuredTrainingEvidence.ts').decodeStructuredTrainingEvidence;
const fixture = read(path.join(prior, 'roundtrip-chromium.json'));
const source = fixture.metrics.structuredTrainingEvidence, notes = fixture.report.recentSessionObservations;
assert.deepEqual(beforeDecode(fixture.block), source);
assert.equal(beforeFormat(source, notes).join('\n'), fixture.block);
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const patterns = ['ordinary', 'technique', 'practice'].map(id => source.rows.find(r => r.setId === id));
// Identical acceptance-review workload assumptions. These are size projections,
// not newly inferred user training, imported data or canonical analytical inputs.
function model(workouts, sets = 18) {
  const out = { ...source, rows: [] };
  for (let s = 0; s < workouts; s++) for (let j = 0; j < sets; j++) {
    const row = structuredClone(j < 12 ? patterns[0] : j < 15 ? patterns[1] : patterns[2]);
    const ex = Math.floor(j / 3), offset = (Math.floor(s / 5) * 7 + s % 5) * 86400000;
    const at = source.generatedAt - offset - j * 120000;
    row.setId = uuid(100000 + s * sets + j);
    row.session = { ...row.session, id: uuid(s + 1), name: 'Representative completed workout', startedAt: source.generatedAt - offset - 3600000, endedAt: source.generatedAt - offset, endedAtIso: new Date(source.generatedAt - offset).toISOString() };
    row.identity = { ...row.identity, trackId: uuid(100 + ex), sourceExerciseId: uuid(200 + ex), canonicalExerciseId: uuid(200 + ex), exerciseName: 'Representative exercise ' + (ex + 1) };
    row.completedAt = at; row.provenance.createdAt = at - 1000; row.provenance.occurrenceId = uuid(1000 + s * 6 + ex);
    row.provenance.snapshot.capturedAt = at; row.provenance.snapshot.exerciseId = row.identity.canonicalExerciseId;
    if (row.eligibility.exposureEvent) { row.eligibility.exposureEvent.at = at; row.eligibility.exposureEvent.canonicalExerciseId = row.identity.canonicalExerciseId; }
    row.rawObservationRefs = []; out.rows.push(row);
  }
  return out;
}
const definitions = text => Object.fromEntries([...new Set([...text.matchAll(/^([A-Z]{2})\d+ = /gm)].map(m => m[1]))].map(prefix => [prefix, [...text.matchAll(new RegExp('^' + prefix + '\\d+ = ', 'gm'))].length]));
const size = text => ({ characters: text.length, bytesUtf8: Buffer.byteLength(text), incrementalCharacters: text.length ? text.length + 1 : 0, estimatedTokens: Math.ceil(text.length / 4) });
function medianRuntime(fn) {
  fn(); const runs = [];
  for (let i = 0; i < 7; i++) { const at = performance.now(); fn(); runs.push(performance.now() - at); }
  return { medianMs: runs.sort((a, b) => a - b)[3], runs: 7 };
}
const workloads = [
  ['zero', { ...source, rows: [] }, 0, 'Measured empty formatter'],
  ['seven', source, 11980, 'Measured existing diagnostic fixture'],
  ['six', { ...source, rows: source.rows.filter(r => r.setId !== 'invalid') }, 10813, 'Measured fixture projection'],
  ['workout', model(1), 29355, 'Modeled 18-set/6-exercise workout'],
  ['week', model(5), 130483, 'Modeled 5-workout/90-set week'],
  ['lookback', model(129), 3275393, 'Modeled 129-workout/2322-set lookback'],
];
const scenarios = workloads.map(([name, evidence, baseline, status]) => {
  const unchanged = structuredClone(evidence), before = beforeFormat(evidence, notes).join('\n'), after = afterFormat(evidence, notes).join('\n');
  assert.equal(before.length, baseline, name);
  assert.deepEqual(evidence, unchanged, `${name} source mutation`);
  assert.equal(afterFormat(evidence, notes).join('\n'), after, `${name} nondeterminism`);
  if (evidence.rows.length) { assert.deepEqual(beforeDecode(before), evidence); assert.deepEqual(afterDecode(after), evidence); }
  else { assert.equal(beforeDecode(before), undefined); assert.equal(afterDecode(after), undefined); }
  const fixed = after.split('\n').filter(line => !/^[A-Z]{2}\d+ = /.test(line) && (!line.startsWith('|') || line.startsWith('|Set ID|') || line.startsWith('|---'))).join('\n').length;
  fs.writeFileSync(path.join(dir, `codec-${name}-after.txt`), after);
  return { name, status, rows: evidence.rows.length, before: size(before), after: size(after), savings: before.length - after.length, percent: before.length ? 100 * (before.length - after.length) / before.length : 0, fixedSchemaAndLegendCharacters: fixed, dictionaryDefinitions: definitions(after), sourceAndIndependentReconstructionExact: true, runtime: { serializeBefore: medianRuntime(() => beforeFormat(evidence, notes).join('\n')), serializeAfter: medianRuntime(() => afterFormat(evidence, notes).join('\n')), reconstructBefore: medianRuntime(() => beforeDecode(before)), reconstructAfter: medianRuntime(() => afterDecode(after)) } };
});
const adversarial = { ...source, rows: [] };
const mutations = [
  row => { delete row.measurement.weight; },
  row => { row.measurement.weight = 0; },
  row => { row.measurement.weight = null; },
  row => { delete row.measurement.rir; },
  row => { row.measurement.rir = null; },
  row => { row.provenance.snapshot = null; },
  row => { row.completedAt = null; row.provenance.snapshot.capturedAt = null; },
  row => { row.provenance.snapshot.setOverride = {}; },
  row => { row.provenance.snapshot.setOverride = { objective: 'unspecified' }; },
  row => { row.provenance.snapshot.setOverride = { executionStandard: { kind: 'unknown' } }; },
  row => { row.provenance.snapshot.setOverride = { executionStandard: null }; },
  row => { row.provenance.snapshot.performedExercise = 'invalid literal'; },
  row => { row.provenance.occurrenceId = null; row.context = null; row.eligibility.intent = null; },
  row => { row.eligibility.exposureEvent = null; },
  row => { row.eligibility.exposureEvent.canonicalExerciseId = null; row.eligibility.exposureEvent.at = 0; },
  row => { row.identity.canonicalExerciseId = 'distinct canonical'; },
  row => { row.identity.sourceExerciseId = 'distinct source'; },
  row => { row.provenance.snapshot.operation = 'explicit_correction'; row.provenance.snapshot.capturedAt++; },
  row => { row.eligibility.prCandidate = { eligible: false, reasons: ['same', 'same', 'different | é🙂\nreason'] }; },
];
mutations.forEach((mutate, index) => { const row = structuredClone(patterns[0]); row.setId = `distinct | é🙂\n${index}`; row.rawObservationRefs = [`different-source-${index}`]; mutate(row); adversarial.rows.push(row); });
const adverseText = afterFormat(adversarial, notes).join('\n');
fs.writeFileSync(path.join(dir, 'adversarial-source.json'), JSON.stringify(adversarial, null, 2));
fs.writeFileSync(path.join(dir, 'modeled-week-source.json'), JSON.stringify(model(5)));
fs.writeFileSync(path.join(dir, 'modeled-lookback-source.json'), JSON.stringify(model(129)));
assert.deepEqual(afterDecode(adverseText), adversarial);
assert.deepEqual(afterDecode(adverseText.replaceAll('\n', '\r\n')), adversarial);
assert.deepEqual(afterDecode('Recent human observation\nGP1 = not JSON\nStructured evidence: quoted prose\n' + adverseText + '\nGP1 = also not a definition\n'), adversarial);
assert.deepEqual(beforeDecode(beforeFormat(adversarial, notes).join('\n')), adversarial);
const afterInstructions = moduleAt('src/domain/coaching/isolatedWorkoutReturnInstructions.ts').getGymCoachReturnInstructions();
const beforeInstructions = read(path.join(prior, 'verified-instructions-chromium.json')).instructions;
fs.writeFileSync(path.join(dir, 'instructions-current.txt'), afterInstructions);
assert.equal(beforeInstructions.length, 6171);
const report = { slice: 'I.7.E.2.2a', baseline: '31fc14c plus preserved uncommitted E.2.2', scenarios, adversarial: { cases: mutations.length, exact: true }, instructions: { before: size(beforeInstructions), after: size(afterInstructions), savings: beforeInstructions.length - afterInstructions.length }, tokenMethod: 'ceil(UTF-16 characters/4), estimate only; no model tokenizer installed', workloadAssumptions: { workoutsPerWeek: 5, setsPerWorkout: 18, exercisesPerWorkout: 6, ordinary: 12, productiveTechnique: 3, practice: 3, uuidLength: 36, addedHumanNotes: false, noScopeChange: true }, newCodec: 'structured_compact_2', factualContractUnchanged: 'structured_training_v1', countOrCharacterCap: false };
fs.writeFileSync(path.join(dir, 'codec-verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
