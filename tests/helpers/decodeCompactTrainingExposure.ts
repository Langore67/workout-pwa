/** Independent test-only reader for the documented compact export, not a
 * production calculation or an alternate evidence model. No counts/deltas are
 * calculated: every observed value and nullable comparison is read from text. */
import { expandCompactExposureTables } from './expandCompactExposureTables';
export function decodeCompactTrainingExposure(text: string): any {
  text = expandCompactExposureTables(text);
  const lines = text.split('\n');
  const definitions: Record<string, any> = {};
  for (const line of lines) {
    const match = /^([HCDL]\d+) = (.*)$/.exec(line);
    if (match) definitions[match[1]] = JSON.parse(match[2]);
  }
  const table = (heading: string) => {
    const start = lines.indexOf(heading);
    if (start < 0) throw new Error(`Missing table ${heading}`);
    const rows: string[][] = [];
    for (let i = start + 3; lines[i]?.startsWith('| '); i++) rows.push(lines[i].slice(2, -2).split(' | '));
    return rows;
  };
  const header = /^As of: (.*?) \| Timezone: (.*?) \| Taxonomy contract: /.exec(lines[1])!;
  const comparisons: any = {
    generatedAt: Date.parse(header[1]), timeZone: JSON.parse(header[2]),
    historyCoverageBasis: lines.find(l => l.startsWith('History coverage basis: '))!.slice('History coverage basis: '.length),
    limitations: Object.keys(definitions).filter(key => /^L\d+$/.test(key)).map(key => definitions[key]), windows: {},
  };
  const kinds: string[] = [];
  const makePeriod = (interval: string, dates: string, elapsed: string, ref: string) => {
    if (interval === '-') return null;
    const match = /^\[(.*?),(.*?)(\]|\))$/.exec(interval)!;
    const [startLocalDate, endLocalDate] = dates.split('..');
    return { boundary: { startAt: Date.parse(match[1]), endAt: Date.parse(match[2]), endExclusive: match[3] === ')', startLocalDate, endLocalDate, elapsedMilliseconds: Number(elapsed) }, coverage: structuredClone(definitions[ref]), observedCounts: {} };
  };
  for (const [kind, current, previous, local, elapsed, refs, comparison] of table('Period boundaries')) {
    const [cDates, pDates] = local.split(' > '), [cElapsed, pElapsed] = elapsed.split('/'), [cRef, pRef] = refs.split('/');
    const [availability, semantics] = comparison.split('/');
    kinds.push(kind);
    comparisons.windows[kind] = { kind, semantics, availability, current: makePeriod(current, cDates, cElapsed, cRef), previous: makePeriod(previous, pDates, pElapsed, pRef), counts: {} };
  }
  const value = (token: string) => {
    if (token === '-') return { observed: undefined, available: null };
    const match = /^(~?)(-?\d+)(?:of(\d+))?$/.exec(token);
    if (!match) throw new Error(`Invalid observation ${token}`);
    return { observed: Number(match[2]), available: match[1] ? null : Number(match[2]), ...(match[3] === undefined ? {} : { denominator: Number(match[3]) }) };
  };
  const put = (object: any, path: string, v: any) => {
    const [group, key] = path.split('.');
    if (key) { object[group] ??= {}; object[group][key] = v; }
    else object[group] = v;
  };
  const denominators: Array<{ kind: string; side: string; field: string; denominator: number }> = [];
  for (const line of lines.filter(l => /^\| .* \[[a-zA-Z]+(?:\.[a-zA-Z_]+)?\] \| /.test(l))) {
    const [label, ...cells] = line.slice(2, -2).split(' | ');
    const path = /\[([^\]]+)\]$/.exec(label)![1];
    cells.forEach((cell, i) => {
      const p = comparisons.windows[kinds[i]];
      const [c, prev, delta] = (cell === '.' ? '0/0/0' : cell).split('/');
      const current = value(c), previous = value(prev);
      put(p.current.observedCounts, path, current.observed);
      if (p.previous) put(p.previous.observedCounts, path, previous.observed);
      put(p.counts, path, { current: current.available, previous: previous.available, difference: delta === '-' ? null : Number(delta) });
      if ('denominator' in current) denominators.push({ kind: kinds[i], side: 'current', field: path, denominator: current.denominator! });
      if ('denominator' in previous) denominators.push({ kind: kinds[i], side: 'previous', field: path, denominator: previous.denominator! });
    });
  }
  // Check every explicitly printed denominator against its own retained period
  // total rather than silently accepting inconsistent fraction presentation.
  for (const row of denominators) {
    const c = comparisons.windows[row.kind][row.side].observedCounts;
    const expected = row.field.startsWith('controlProvenance.') || row.field === 'completeness.controlClassified' ? c.controlSets : c.qualifyingSets;
    if (row.denominator !== expected) throw new Error(`Denominator mismatch: ${row.field}`);
  }
  const catalogLaterality: any[] = [];
  const keys = ['qualifyingSets', 'controlSets', 'performedSideSets', 'controlPerformedSideSets'];
  const vector = (token: string) => {
    if (token === 'z') return ['0', '0', '0', '0'];
    if (token === '~z') return ['~0', '~0', '~0', '~0'];
    if (token === '-') return ['-', '-', '-', '-'];
    const tokens = token.split(',');
    while (tokens.length < 4) tokens.push('0');
    if (tokens.length !== 4) throw new Error('Invalid exercise vector');
    return tokens;
  };
  const exercises = table('Canonical exercise evidence').map(([id, name, source, ref, catalog, ...cells]) => {
    const metadata = structuredClone(definitions[ref]);
    if (metadata.classification) metadata.classification.issues = metadata.classification.issues.map((key: string) => definitions[key]);
    const canonicalExerciseId = JSON.parse(id), exerciseName = JSON.parse(name), sourceExerciseId = source === '=' ? canonicalExerciseId : JSON.parse(source);
    if (catalog !== '-') {
      const [, index, override] = /^@(\d+)(?::(.*))?$/.exec(catalog)!;
      catalogLaterality[Number(index)] = { id: canonicalExerciseId, name: exerciseName, laterality: override ?? metadata.classification.laterality.exercise };
    }
    const windows = Object.fromEntries(cells.map((cell, i) => {
      const [observed, delta] = (cell === '.' ? 'z>z;z' : cell).split(';');
      const [c, p] = observed.split('>');
      const current = vector(c).map(value), previous = vector(p).map(value), differences = vector(delta);
      return [kinds[i], {
        current: Object.fromEntries(keys.map((key, j) => [key, current[j].observed])),
        previous: p === '-' ? null : Object.fromEntries(keys.map((key, j) => [key, previous[j].observed])),
        differences: Object.fromEntries(keys.map((key, j) => [key, { current: current[j].available, previous: previous[j].available, difference: differences[j] === '-' ? null : Number(differences[j]) }])),
      }];
    }));
    return { ...(canonicalExerciseId === null ? {} : { canonicalExerciseId }), ...(sourceExerciseId === null ? {} : { sourceExerciseId }), name: exerciseName, ...metadata, windows };
  });
  for (const [index, id, name, laterality] of table('Catalog-only laterality (catalog-wide; no period exposure inferred)')) catalogLaterality[Number(index)] = { id: JSON.parse(id), name: JSON.parse(name), laterality: JSON.parse(laterality) };
  const scope = /^Exposure scope: daily_5_windows_v1\./m.test(text) ? { scope: 'daily_5_windows_v1' } : {};
  return { ...scope, comparisons, catalogLaterality, exercises };
}
