/** Structural routing only: no parser probes, capability switches or database access. */
export type ActivityImportFormat = 'v2' | 'v1' | 'legacy' | 'cardio-v1' | 'mesocycle';
export type ActivityImportDiagnostic = { severity: 'error' | 'warning'; code: string; line?: number; message: string };
export type ActivityFormatDetection = {
  originalText: string;
  parserText: string;
  contractText: string;
  format?: ActivityImportFormat;
  diagnostics: ActivityImportDiagnostic[];
  metadata: Record<string, string>;
};
const aliases: Record<string, string> = { 'avg hr': 'average hr', 'max hr': 'maximum hr', calories: 'energy' };
const sessionKeys = new Set(['format version', 'session', 'date', 'start', 'end', 'activity type', 'intent', 'cardio format']);
const metricKeys = new Set(['distance', 'active duration', 'elapsed duration', 'duration', 'average hr', 'maximum hr',
  'elevation gain', 'route id', 'route name', 'provider', 'provider workout id', 'source', 'steps', 'steps source', 'energy', 'hr zone source']);
const setPrefix = /^(warmup|work|drop|failure|practice|technique|mobility|corrective|diagnostic|rehab|conditioning|test|cardio)\s+/i;
const notesHeader = /^(session[\t ]+notes|start state|end verdict|carry forward)\s*:/i;
const bareSessionNotesHeader = /^session[\t ]+notes$/i;
const section = /^(?:exercises?\s*:?|correctives|main lifts|accessories|conditioning)\s*$/i;

function followsSetLine(lines: string[], index: number): boolean {
  const next = lines.slice(index + 1).find(line => line.trim())?.trim() ?? '';
  return setPrefix.test(next);
}

export function detectActivityFormat(originalText: string): ActivityFormatDetection {
  const result: ActivityFormatDetection = { originalText, parserText: '', contractText: '', diagnostics: [], metadata: {} };
  const issue = (code: string, message: string, line?: number, severity: 'error' | 'warning' = 'error') => result.diagnostics.push({ severity, code, message, ...(line ? { line } : {}) });
  const lines = originalText.replace(/\r\n?/g, '\n').split('\n');
  const occupied = lines.flatMap((line, i) => line.trim() ? [i] : []);
  if (!occupied.length) { issue('empty_input', 'Paste one completed activity.'); return result; }
  if (lines[occupied[0]].trimStart().startsWith('{')) {
    try {
      const candidate = JSON.parse(originalText);
      if (candidate?.format === 'ironforge.mesocycle') { result.format = 'mesocycle'; result.parserText = originalText; result.contractText = originalText; return result; }
    } catch {
      if (/"format"\s*:\s*"ironforge\.mesocycle"/.test(originalText)) {
        result.format = 'mesocycle'; result.parserText = originalText; result.contractText = originalText;
        issue('invalid_json', 'Mesocycle plan must be valid JSON.'); return result;
      }
    }
  }
  const first = occupied[0], last = occupied[occupied.length - 1];
  if (/^```/.test(lines[first].trim())) {
    if (!/^```(?:text|plaintext|txt)?\s*$/i.test(lines[first].trim()) || first === last || lines[last].trim() !== '```') {
      issue('invalid_fence', 'Use one complete plain-text code fence around one activity.'); return result;
    }
    lines[first] = ''; lines[last] = '';
  }
  if (lines.some(line => /^```|^~~~/.test(line.trim()))) { issue('multiple_blocks', 'Paste one activity with at most one enclosing plain-text code fence.'); return result; }
  // V2 notes are terminal; V1 notes may resume at an explicit section or an exercise.
  const firstColonNotes = lines.findIndex(line => notesHeader.test(line.trim()));
  const firstBareNotes = lines.findIndex((line, index) =>
    bareSessionNotesHeader.test(line.trim()) && !followsSetLine(lines, index));
  // A bare heading is a V1 tolerance only. Preserve the prior V2 routing when the
  // input declares Version 2 before this line.
  const bareNotesHasV2Preamble = firstBareNotes >= 0 && lines.slice(0, firstBareNotes)
    .some(line => /^Format\s+Version\s*:\s*2\s*$/i.test(line.trim()));
  const firstNotes = firstColonNotes >= 0 ? firstColonNotes
    : firstBareNotes >= 0 && !bareNotesHasV2Preamble ? firstBareNotes : -1;
  const preamble = firstNotes < 0 ? lines : lines.slice(0, firstNotes);
  const v2Notes = preamble.some(line => /^Format\s+Version\s*:\s*2\s*$/i.test(line.trim()));
  const structural = [...lines];
  let inNotes = false, hasExerciseSyntax = false, hasHeader = false, cardioEvidence = false;
  const unknown: { line: number; value: string }[] = [];
  const seen = new Map<string, string>();
  for (let index = 0; index < lines.length; index++) {
    const value = lines[index].trim(), line = index + 1;
    if (!value) continue;
    if (inNotes) {
      if (v2Notes) { structural[index] = ''; continue; }
      const next = lines.slice(index + 1).find(text => text.trim())?.trim() ?? '';
      if (notesHeader.test(value)) { structural[index] = ''; continue; }
      if (section.test(value) || value.startsWith('#') || (!value.includes(':') && !setPrefix.test(value) && setPrefix.test(next))) inNotes = false;
      else {
        // The historical parser resumes on these labels; do not silently interpret
        // note prose as a new session declaration in a centralized import.
        if (/^(session|date|start|end|activity type|intent|cardio format)\s*:/i.test(value)) issue('ambiguous_notes', 'Metadata inside V1 notes is ambiguous. Move actual metadata before the notes, or prefix prose with a bullet.', line);
        structural[index] = ''; continue;
      }
    }
    if (notesHeader.test(value)) {
      inNotes = true; structural[index] = '';
      if (v2Notes && /^Session Notes\s*:\s*$/i.test(value)) lines[index] = 'Session Notes:';
      continue;
    }
    if (!v2Notes && bareSessionNotesHeader.test(value) && !followsSetLine(lines, index)) {
      inNotes = true; structural[index] = '';
      continue;
    }
    if (/^IF\s+Workout$/i.test(value)) {
      if (hasHeader) issue('multiple_activities', 'Repeated IF Workout header: paste one activity at a time.', line);
      lines[index] = 'IF Workout'; structural[index] = lines[index];
      hasHeader = true; continue;
    }
    if (/^IF\s+(?:Workout|Cardio|Activity)\b/i.test(value)) { issue('unsupported_declaration', 'Use the supported IF Workout header and Format Version: 1 or 2.', line); continue; }
    if (/^Format\s+Version\b/i.test(value) && !/^Format\s+Version\s*:/i.test(value)) { issue('unsupported_declaration', 'Declare an explicit Format Version: 1 or Format Version: 2.', line); continue; }
    if (setPrefix.test(value) && !/^Cardio\s+Format\s*:/i.test(value)) { hasExerciseSyntax = true; continue; }
    if (section.test(value) || value.startsWith('#')) { hasExerciseSyntax = true; continue; }
    const match = value.match(/^([^:]+?)\s*:\s*(.*)$/);
    if (!match) { hasExerciseSyntax = true; continue; }
    const label = match[1].trim().toLowerCase().replace(/\s+/g, ' '), key = aliases[label] ?? label;
    if (['objective', 'exposure', 'execution'].includes(key)) {
      hasExerciseSyntax = true;
      lines[index] = `${key[0].toUpperCase() + key.slice(1)}: ${match[2].trim()}`; structural[index] = lines[index];
      continue;
    }
    if (!sessionKeys.has(key) && !metricKeys.has(key) && !/^hr zone \d+$/.test(key)) { unknown.push({ line, value }); continue; }
    // IDs are opaque. Remove one syntax separator space only; preserve the rest.
    const opaque = key === 'provider workout id';
    const rawValue = opaque ? lines[index].replace(/^\s*[^:]+:\s?/, '') : match[2].trim();
    if (seen.has(key)) {
      if (seen.get(key) !== rawValue) issue('conflicting_metadata', `Conflicting ${match[1].trim()} values. Reconcile them before importing.`, line);
      else { issue('repeated_metadata', `Identical ${match[1].trim()} repeated; one value will be used.`, line, 'warning'); lines[index] = ''; structural[index] = ''; }
      continue;
    }
    seen.set(key, rawValue); result.metadata[key] = rawValue;
    if (metricKeys.has(key) || /^hr zone \d+$/.test(key) || ['activity type', 'intent', 'cardio format'].includes(key)) cardioEvidence = true;
    // Existing parsers accept these labels but not all spacing permutations.
    if (!opaque) { lines[index] = `${key.replace(/\b\w/g, char => char.toUpperCase())}: ${rawValue}`; structural[index] = lines[index]; }
  }
  const version = result.metadata['format version'];
  if (version !== undefined && !['1', '2'].includes(version)) issue('unsupported_version', `Unsupported Format Version: ${version || '(blank)'}. Use 1 or 2.`);
  if (version === '2') result.format = 'v2';
  else if (version === '1') result.format = !hasExerciseSyntax && cardioEvidence ? 'cardio-v1' : 'v1';
  else if (result.metadata.date && hasExerciseSyntax) result.format = 'legacy';
  else issue('ambiguous_format', 'Declare IF Workout and Format Version: 1 for dedicated cardio, or provide a recognized workout with Date and completed exercise sets.');
  for (const row of unknown) {
    // Existing V1 prose-only cardio metadata remains prose, not a new measurement.
    if (result.format !== 'cardio-v1' && result.format !== 'v2' && /^(?:avg cadence|max cadence|cadence|pace|avg pace|max pace|route|elevation|hr)\s*:/i.test(row.value)) {
      issue('legacy_prose_metadata', 'Legacy metadata is retained as prose; it is not a canonical measurement.', row.line, 'warning');
    } else issue('unsupported_field', `Unsupported field: ${row.value.split(':')[0]}. Use a supported field or put qualitative prose under Session Notes.`, row.line);
  }
  result.parserText = lines.join('\n'); result.contractText = structural.join('\n');
  return result;
}
