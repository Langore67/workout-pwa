import type { TrainingExposureEvidence } from '../../domain/training/trainingExposureEvidence';
import type { ExposureCountDifference, ExposurePeriodCounts, ExposureComparisonPeriod } from '../../domain/training/trainingExposureComparisons';
import { MOVEMENT_TAXONOMY_VERSION } from '../../domain/training/movementTaxonomyContract';
import { compactExposureTables } from './compactExposureTables';
import type { DailyTrainingExposureEvidence } from './dailyTrainingExposure';

const allPeriods = [['week_to_date', 'WTD'], ['previous_complete_week', 'PFW'], ['rolling_14_days', 'R14'], ['rolling_28_days', 'R28'], ['rolling_90_days', 'R90'], ['all_history', 'ALL']] as const;
const label = (value: string) => value === 'anti_rotation' ? 'Anti-rotation' : value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
// Preserve pipes, line breaks and exceptional diagnostic text without normalizing it.
const json = (value: unknown) => JSON.stringify(value).replaceAll('|', '\\u007c');
const table = (heading: string, columns: string[], rows: string[][]) => [heading, `| ${columns.join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`, ...rows.map(row => `| ${row.join(' | ')} |`), ''];
const signed = (value: number | null) => value === null ? '-' : value > 0 ? `+${value}` : String(value);
const observation = (n: number, available: number | null) => `${available === null ? '~' : ''}${n}`;

function countCell(c: number, p: number | undefined, delta: ExposureCountDifference, denominator?: [number, number | undefined]) {
  if (c === 0 && p === 0 && delta.current === 0 && delta.previous === 0 && delta.difference === 0 && !denominator) return '.';
  const current = `${observation(c, delta.current)}${denominator ? `of${denominator[0]}` : ''}`;
  const previous = p === undefined ? '-' : `${observation(p, delta.previous)}${denominator ? `of${denominator[1]}` : ''}`;
  return `${current}/${previous}/${signed(delta.difference)}`;
}

/** Formatting only: no comparison, eligibility, or classification is recomputed. */
export function formatTrainingExposureEvidence(evidence: TrainingExposureEvidence | DailyTrainingExposureEvidence): string[] {
  const { comparisons } = evidence;
  const daily = 'scope' in evidence;
  const periods = daily ? allPeriods.slice(0, 5) : allPeriods;
  const windows = periods.map(([key]) => comparisons.windows[key as keyof typeof comparisons.windows]);
  const columns = ['Metric [canonical field]', ...periods.map(([, short]) => short)];
  const coverage: string[] = [];
  const reference = (values: string[], value: string, prefix: string) => {
    let index = values.indexOf(value);
    if (index < 0) { index = values.length; values.push(value); }
    return `${prefix}${index + 1}`;
  };
  const coverageRef = (p: ExposureComparisonPeriod) => reference(coverage, json(p.coverage), 'H');
  const interval = (p: ExposureComparisonPeriod) => `[${new Date(p.boundary.startAt).toISOString()},${new Date(p.boundary.endAt).toISOString()}${p.boundary.endExclusive ? ')' : ']'}`;
  const dates = (p: ExposureComparisonPeriod) => `${p.boundary.startLocalDate}..${p.boundary.endLocalDate}`;
  const field = (path: string, title: string, denominator?: 'qualifyingSets' | 'controlSets') => {
    const [group, key] = path.split('.');
    const get = (c: ExposurePeriodCounts) => key ? (c[group as keyof ExposurePeriodCounts] as Record<string, number>)[key] : c[group as keyof ExposurePeriodCounts] as number;
    return [`${title} [${path}]`, ...windows.map(p => {
      const delta = key ? (p.counts[group as keyof ExposurePeriodCounts] as Record<string, ExposureCountDifference>)[key] : p.counts[group as keyof ExposurePeriodCounts] as ExposureCountDifference;
      return countCell(get(p.current.observedCounts), p.previous ? get(p.previous.observedCounts) : undefined, delta, denominator ? [p.current.observedCounts[denominator], p.previous?.observedCounts[denominator]] : undefined);
    })];
  };
  const group = (key: 'specificPatterns' | 'familyRollups' | 'broadOnly' | 'controlAccounting' | 'provenance' | 'controlProvenance' | 'controlSpecificPatterns' | 'completeness', title: string, denominator?: 'qualifyingSets' | 'controlSets') => {
    const keys = [...new Set(windows.flatMap(p => [...Object.keys(p.current.observedCounts[key]), ...Object.keys(p.previous?.observedCounts[key] ?? {})]))];
    return table(title, columns, keys.map(name => field(`${key}.${name}`, label(name), key === 'completeness' && name !== 'denominator' && name !== 'controlDenominator' ? name === 'controlClassified' ? 'controlSets' : 'qualifyingSets' : denominator)));
  };
  const activity = [
    field('qualifyingStrengthSessions', 'Qualifying strength sessions'), field('qualifyingSets', 'Qualifying sets'),
    field('workingSets', 'Working sets'), field('dropSets', 'Drop sets'), field('failureSets', 'Failure sets'),
    field('accessorySets', 'Accessory sets'), field('controlSets', 'Corrective/control sets (outside qualifying totals)'),
    ...Object.keys(windows[0].current.observedCounts.accounting).map(key => field(`accounting.${key}`, key === 'pattern' ? 'Specific-pattern sets' : key === 'broad_only' ? 'Broad-only sets' : `Accounting: ${label(key)}`)),
  ];
  const lines = [
    'Training Exposure',
    `As of: ${new Date(comparisons.generatedAt).toISOString()} | Timezone: ${json(comparisons.timeZone)} | Taxonomy contract: ${MOVEMENT_TAXONOMY_VERSION}`,
    ...(daily ? ['Exposure scope: daily_5_windows_v1. WTD/PFW/R14/R28/R90 and prior comparisons; all-time stays in IronForge. Rows retain recorded-window exposure or unresolved evidence. Omitted history does not mean never performed; missing is not zero. Historical best performance is independent.'] : []),
    `Windows: WTD = week to date; PFW = previous full week; R14/R28/R90 = rolling 14/28/90 days${daily ? '' : '; ALL = all history (no preceding comparison)'}. Weeks start Monday; equivalent rolling comparisons preserve local final-day progress, not equal milliseconds across DST.`,
    'Summary cells: current/previous/signed difference; . = measured 0/0/0; - = unavailable (never zero); ~N = N recorded observations with unavailable/partial period coverage. NofD retains an explicit numerator and denominator. See boundaries/coverage and legends below.',
    '',
    ...table('Period boundaries', ['Window', 'Current UTC', 'Previous UTC', 'Local dates C > P', 'Elapsed ms C/P', 'Coverage C/P', 'Comparison availability / semantics'], windows.map((p, i) => [periods[i][0], interval(p.current), p.previous ? interval(p.previous) : '-', `${dates(p.current)} > ${p.previous ? dates(p.previous) : '-'}`, `${p.current.boundary.elapsedMilliseconds}/${p.previous ? p.previous.boundary.elapsedMilliseconds : '-'}`, `${coverageRef(p.current)}/${p.previous ? coverageRef(p.previous) : '-'}`, `${p.availability}/${p.semantics}`])),
    ...table('Training activity summary', columns, activity),
    'Accounting is mutually exclusive: pattern + broad_only + accessory + missing + unmapped + invalid + unsupported + conflicting + unresolved_identity = qualifying sets; working + drop + failure = qualifying sets. Controls are separate.', '',
    ...group('specificPatterns', 'Specific movement patterns'),
    'Family roll-ups are alternate aggregations, never additional sets. Broad-only/accessory exposure is excluded. Independent glute extension, core, rotation and anti-rotation remain in specific patterns.',
    ...group('familyRollups', 'Alternate movement-family roll-ups (not additional exposure)'),
    ...group('broadOnly', 'Broad-only family evidence (no fabricated specific pattern)'),
    ...group('completeness', 'Classification completeness (explicit numerator/denominator where applicable)'),
    ...group('provenance', 'Qualifying-set provenance (explicit qualifying-set denominators)', 'qualifyingSets'),
    ...group('controlAccounting', 'Control classification (outside qualifying exposure)'),
    ...group('controlProvenance', 'Control provenance (explicit control denominators)', 'controlSets'),
    ...group('controlSpecificPatterns', 'Control movement patterns (outside qualifying exposure)'),
    ...table('Performed-set laterality (observed side-specific counts; no bilateral-equivalent conversion)', columns, [field('performedSideSets', 'Qualifying side-specific sets'), field('controlPerformedSideSets', 'Control side-specific sets')]),
    'Exercise-level laterality describes catalog metadata, not a performed side; it does not populate historical set laterality. Catalog scope is not restricted to a reporting period.', '',
    'Comparison limitations',
    ...comparisons.limitations.map((text, i) => `L${i + 1} = ${json(text)}`),
    '- Broad-only counts above identify families, not specific patterns, and limit specific-pattern comparability. Valid classification coverage is not specific-pattern coverage.',
    '- Recorded session history does not prove complete workout logging. Counts and signed changes are evidence, not adequacy ratings, targets or recommendations.', '',
    'Technical legends',
    'Compact evidence format: 1. Summary field paths refer to canonical evidence, not new calculations. [a,b] includes both UTC endpoints; [a,b) excludes the end; all starts inclusive. Local dates and elapsed milliseconds are supplied separately.',
    `History coverage basis: ${comparisons.historyCoverageBasis}`,
    ...coverage.map((value, i) => `H${i + 1} = ${value}`),
  ];
  const diagnostics: string[] = [];
  const classifications: string[] = [];
  const catalogIndexes = new Set<number>();
  const vector = (values: string[]) => {
    if (values.every(n => n === '0')) return 'z';
    if (values.every(n => n === '~0')) return '~z';
    if (values.every(n => n === '-')) return '-';
    const trimmed = [...values];
    while (trimmed.length > 1 && trimmed[trimmed.length - 1] === '0') trimmed.pop();
    return trimmed.join(',');
  };
  const exerciseKeys = ['qualifyingSets', 'controlSets', 'performedSideSets', 'controlPerformedSideSets'] as const;
  const exerciseRows = evidence.exercises.map(e => {
    const classification = e.classification ? { ...e.classification, issues: e.classification.issues.map(issue => reference(diagnostics, json(issue), 'D')) } : undefined;
    const ref = reference(classifications, json({ origin: e.origin, ...(classification ? { classification } : {}) }), 'C');
    const catalogIndex = evidence.catalogLaterality.findIndex(c => c.id === e.canonicalExerciseId && c.name === e.name);
    let catalog = '-';
    if (catalogIndex >= 0) {
      catalogIndexes.add(catalogIndex);
      const laterality = evidence.catalogLaterality[catalogIndex].laterality;
      catalog = `@${catalogIndex}${laterality === e.classification?.laterality.exercise ? '' : `:${laterality}`}`;
    }
    return [json(e.canonicalExerciseId ?? null), json(e.name), e.sourceExerciseId === e.canonicalExerciseId ? '=' : json(e.sourceExerciseId ?? null), ref, catalog, ...periods.map(([key]) => {
      const p = e.windows[key as keyof typeof e.windows];
      const c = vector(exerciseKeys.map(k => observation(p.current[k], p.differences[k].current)));
      const previous = p.previous ? vector(exerciseKeys.map(k => observation(p.previous![k], p.differences[k].previous))) : '-';
      const delta = vector(exerciseKeys.map(k => signed(p.differences[k].difference)));
      return c === 'z' && previous === 'z' && delta === 'z' ? '.' : `${c}>${previous};${delta}`;
    })];
  });
  lines.push(
    'Diagnostic and classification references are exact shared definitions, including unique exceptions. JSON escaping preserves original names and diagnostic text. D references expand only inside classification issues arrays.',
    ...diagnostics.map((value, i) => `D${i + 1} = ${value}`),
    ...classifications.map((value, i) => `C${i + 1} = ${value}`), '',
    'Exercise cells: C>P;delta, each vector ordered Q,K,SQ,SK = qualifying sets, controls, side-specific qualifying, side-specific controls. Missing trailing vector entries are literal zero; z = four measured zeros; ~z = four recorded zeros with unavailable/partial coverage; - = four unavailable values (or no preceding period). ~ prefixes retain observed-but-unavailable counts. . expands to z>z;z ONLY for two available measured-zero periods. Zero never means absent identity or unlogged training.',
    'Identity/name cells are JSON; null canonical ID means unresolved. Source = means the same canonical ID; null source remains unknown. C references preserve full classification, provenance, origin and both laterality dimensions. Catalog @i references catalog-wide entry i using this row ID/name and classification exercise laterality; @i:value supplies a different catalog laterality explicitly. - means no catalog entry, not unknown laterality. Catalog-only entries follow; original catalog ordering is retained by index.', '',
    ...table('Canonical exercise evidence', ['Canonical ID', 'Exercise', 'Source ID', 'Class', 'Catalog', ...periods.map(([, name]) => name)], exerciseRows),
    ...table('Catalog-only laterality (catalog-wide; no period exposure inferred)', ['Index', 'Canonical ID', 'Exercise', 'Exercise laterality'], evidence.catalogLaterality.flatMap((c, i) => catalogIndexes.has(i) ? [] : [[String(i), json(c.id), json(c.name), json(c.laterality)]])),
  );
  return compactExposureTables(lines);
}
