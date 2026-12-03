// Text representation only. The canonical formatter supplies all values; this
// module shares exact repeated representations without selecting evidence.
type ObjectValue = Record<string, unknown>;
const object = (value: unknown): value is ObjectValue => !!value && typeof value === 'object' && !Array.isArray(value);
const json = (value: unknown) => JSON.stringify(value).replaceAll('|', '\\u007c');

function commonDefaults(rows: ObjectValue[]): ObjectValue {
  const defaults: ObjectValue = {};
  for (const key of Object.keys(rows[0] ?? {})) {
    if (!rows.every(row => Object.prototype.hasOwnProperty.call(row, key))) continue;
    const values = rows.map(row => row[key]);
    if (values.every(object)) defaults[key] = commonDefaults(values);
    else if (!values.some(object)) {
      const counts = new Map<string, number>();
      for (const value of values) counts.set(json(value), (counts.get(json(value)) ?? 0) + 1);
      const best = [...counts].sort((a, b) => b[1] - a[1])[0];
      if (best[1] > 1) defaults[key] = JSON.parse(best[0]);
    }
  }
  return defaults;
}

function difference(row: ObjectValue, defaults: ObjectValue): ObjectValue {
  return Object.fromEntries(Object.entries(row).flatMap(([key, value]) => {
    if (JSON.stringify(value) === JSON.stringify(defaults[key])) return [];
    if (object(value) && object(defaults[key])) {
      const patch = difference(value, defaults[key]);
      return Object.keys(patch).length ? [[key, patch]] : [];
    }
    return [[key, value]];
  }));
}

const signed = (n: number | null) => n === null ? '-' : n > 0 ? `+${n}` : String(n);
function available(token: string): number | null {
  const match = /^(\d+)(?:of\d+)?$/.exec(token);
  return match && Number.isSafeInteger(Number(match[1])) ? Number(match[1]) : null;
}
const vector = (token: string) => token === 'z' ? ['0','0','0','0'] : token === '~z' ? ['~0','~0','~0','~0'] : token === '-' ? ['-','-','-','-'] : [...token.split(','), ...Array(4).fill('0')].slice(0,4);
function shortCell(cell: string, exercise: boolean): string {
  if (cell === '.') return cell;
  if (!exercise) {
    const parts = cell.split('/');
    if (parts.length !== 3) return cell;
    const c = available(parts[0]), p = available(parts[1]);
    return parts[2] === signed(c === null || p === null ? null : c-p) ? parts.slice(0,2).join('/') : cell;
  }
  const [observed, delta] = cell.split(';'), [c, p] = observed.split('>');
  if (!p || delta === undefined) return cell;
  const previous = vector(p);
  const deltas = vector(c).map((n,i) => { const a=available(n), b=available(previous[i]); return signed(a===null||b===null?null:a-b); });
  let expected: string;
  if (deltas.every(n=>n==='0')) expected='z';
  else if (deltas.every(n=>n==='-')) expected='-';
  else { while(deltas.length>1 && deltas[deltas.length-1]==='0') deltas.pop(); expected=deltas.join(','); }
  return delta === expected ? observed : cell;
}

function containsKeys(row: ObjectValue, base: ObjectValue): boolean {
  return Object.keys(base).every(key => Object.prototype.hasOwnProperty.call(row,key) && (!object(base[key]) || (object(row[key]) && containsKeys(row[key],base[key]))));
}

/** Compact format 2: explicit defaults and shared cell templates are all printed
 * in the same export. No values, identities, zero rows or exceptions are dropped. */
export function compactExposureTables(lines: string[]): string[] {
  const classes = lines.flatMap(line => /^C\d+ = /.test(line) ? [JSON.parse(line.slice(line.indexOf(' = ') + 3))] : []);
  const defaults = commonDefaults(classes);
  const patched = classes.map(row => difference(row, defaults));
  const useDefaults = json(defaults).length + 32 + patched.reduce((n, row) => n + json(row).length, 0) < classes.reduce((n, row) => n + json(row).length, 0);
  const counts = new Map<string, number>();
  let countStart = -1;
  for (const line of lines) {
    if (!line.startsWith('| ')) { countStart = -1; continue; }
    const cells = line.slice(2, -2).split(' | ');
    if (cells[0] === 'Metric [canonical field]') { countStart = 1; continue; }
    if (cells[0] === 'Canonical ID' && cells[2] === 'Source ID') { countStart = 5; continue; }
    if (countStart < 0 || cells[0] === '---') continue;
    for (const original of cells.slice(countStart)) {
      const cell=shortCell(original,countStart===5);
      if (cell !== '.') counts.set(cell, (counts.get(cell) ?? 0) + 1);
    }
  }
  const templates = new Map<string, string>();
  // Select by actual textual savings including each definition and reference.
  // There is no record-count cutoff or evidence-ranking rule.
  for (const [value, count] of counts) {
    const ref = `V${templates.size + 1}`;
    if (count * (value.length - ref.length) > `${ref} = ${json(value)}`.length + 1) templates.set(value, ref);
  }
  const rules = [
    'Complete export format: 2. Only Training Exposure tables/class definitions are compact; all other sections remain literal.',
    'Compact tables: | separates columns with no padding; header order is authoritative. In count columns, empty (including omitted trailing columns) means .; = repeats the preceding count cell in this row. These expand before the base cell legends below. Empty exercise Source ID means =; empty Catalog means -. Every identity and row remains present.',
    'V references are exact shared count-cell templates, not shared observations: expand at that row identity and reporting window. Numerically equal values never merge their evidence populations.',
    'Omitted deltas: summary C/P means C/P/difference; exercise C>P means C>P;difference. Difference is signed available current minus available previous, component by component for exercise vectors; any unavailable operand gives -. Explicit deltas, when present, override this rule. Partial ~N stays unavailable for comparison, even though its recorded count is retained.',
    ...(useDefaults ? ['Class defaults recursively supply omitted object properties in each C definition; explicit properties override them. Arrays replace whole arrays; null is literal null, never absence. Expand defaults before resolving D diagnostics. No fields absent from any class are defaulted.', `Class defaults = ${json(defaults)}`] : []),
    'A class definition Cn = Cm + JSON starts with the complete earlier class Cm, then recursively overrides it with JSON; it does not additionally inherit Class defaults. No inherited properties are removed. Each class retains its own identity and full expanded metadata.',
    ...[...templates].map(([value, ref]) => `${ref} = ${json(value)}`),
  ];
  let classIndex = 0;
  countStart = -1;
  const output: string[] = [];
  for (const original of lines) {
    let line = original;
    if (line === 'Technical legends') output.push(...rules, '');
    if (line.startsWith('Compact evidence format: 1.')) line = line.replace('Compact evidence format: 1.', 'Base cell notation: 1.');
    if (/^C\d+ = /.test(line)) {
      let representation=json(useDefaults?patched[classIndex]:classes[classIndex]);
      for(let i=0;i<classIndex;i++) if(containsKeys(classes[classIndex],classes[i])) {
        const candidate=`C${i+1} + ${json(difference(classes[classIndex],classes[i]))}`;
        if(candidate.length<representation.length) representation=candidate;
      }
      line=line.slice(0,line.indexOf(' = ')+3)+representation;
      classIndex++;
    }
    if (!line.startsWith('| ')) { countStart = -1; output.push(line); continue; }
    const cells = line.slice(2, -2).split(' | ');
    if (cells[0] === 'Metric [canonical field]') countStart = 1;
    else if (cells[0] === 'Canonical ID' && cells[2] === 'Source ID') countStart = 5;
    else if (countStart >= 0 && cells[0] !== '---') {
      const raw = cells.map((cell,i)=>i>=countStart?shortCell(cell,countStart===5):cell);
      for (let i = countStart; i < cells.length; i++) cells[i] = raw[i] === '.' ? '' : i > countStart && raw[i] === raw[i - 1] ? '=' : templates.get(raw[i]) ?? raw[i];
      if (countStart === 5) { if (cells[2] === '=') cells[2] = ''; if (cells[4] === '-') cells[4] = ''; }
      while (cells.length > countStart && cells[cells.length - 1] === '') cells.pop();
    }
    output.push(`|${cells.join('|')}|`);
  }
  return output;
}
