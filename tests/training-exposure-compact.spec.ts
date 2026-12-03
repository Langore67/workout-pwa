import { expect, test, type Page } from '@playwright/test';
import { decodeCompactTrainingExposure } from './helpers/decodeCompactTrainingExposure';
import { expandCompactExposureTables } from './helpers/expandCompactExposureTables';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

test.use({ timezoneId: 'America/New_York', trace: 'off', screenshot: 'off', video: 'off' });
async function boot(page: Page) {
  await page.route('**/__compact-exposure', route => route.fulfill({ contentType: 'text/html', body: '<html>Read-only compact exposure test</html>' }));
  await page.goto('/__compact-exposure');
}

for (const variant of ['complete', 'partial', 'empty', 'dst'] as const) test(`exact structured round trip: ${variant} history, diagnostics, catalogs and availability`, async ({ page }) => {
  await boot(page);
  const result = await page.evaluate(async variant => {
    const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const asOf = Date.parse(variant === 'dst' ? '2026-11-02T13:51:00Z' : '2026-11-27T13:51:00Z');
    const taxonomy = (pattern: string) => ({ taxonomyVersion: '1.1.0', disposition: 'pattern', pattern, exerciseLaterality: 'unilateral', provenance: 'reviewed_catalog_mapping' });
    const exercises = [
      { id: 'bench', name: 'Bench | "quotes"\nline\\slash', movementTaxonomy: taxonomy('horizontal_push') },
      { id: 'broad', name: 'Legacy Row', movementPattern: 'pull' },
      { id: 'missing', name: 'Unspecified movement' },
      { id: 'core', name: 'Core', movementTaxonomy: taxonomy('core') },
      { id: 'only', name: 'Catalog only', movementTaxonomy: taxonomy('hinge') },
    ];
    const sessions = [{ id: 'floor', startedAt: asOf - 365 * 86400000, endedAt: asOf - 364 * 86400000 }, { id: 'now', startedAt: asOf - 86400000, endedAt: asOf - 86400000 + 1000 }, { id: 'prior', startedAt: asOf - 20 * 86400000, endedAt: asOf - 20 * 86400000 + 1000 }];
    const tracks = exercises.map(e => ({ id: e.id, exerciseId: e.id, displayName: e.name, trackType: e.id === 'core' ? 'corrective' : 'strength' }));
    const sets = exercises.filter(e => e.id !== 'only').map(e => ({ id: e.id, trackId: e.id, sessionId: 'now', reps: 8, setType: 'working', completedAt: sessions[1].endedAt }));
    sets.push({ ...sets[0], id: 'prior-set', sessionId: 'prior', completedAt: sessions[2].endedAt });
    const args: any = { exercises, tracks, sessions: variant === 'empty' ? [] : variant === 'partial' ? sessions.slice(1, 2) : sessions, sets: variant === 'empty' ? [] : sets, asOf };
    const evidence: any = structuredClone(buildTrainingExposureEvidence(args));
    if (evidence.exercises.length) {
      evidence.exercises[0].sourceExerciseId = 'historical-alias';
      evidence.exercises[0].classification.issues.push('Unique | reason\n"quoted"\\path', 'D1', 'Unique | reason\n"quoted"\\path');
      // Explicit catalog differences must not be silently substituted.
      const catalog = evidence.catalogLaterality.find((c: any) => c.id === evidence.exercises[0].canonicalExerciseId);
      catalog.laterality = 'bilateral';
    }
    const before = JSON.stringify(evidence);
    const text = formatTrainingExposureEvidence(evidence).join('\n');
    return { evidence, text, unchanged: before === JSON.stringify(evidence), repeat: formatTrainingExposureEvidence(evidence).join('\n') };
  }, variant);
  expect(result.unchanged).toBe(true);
  expect(result.text).toBe(result.repeat);
  expect(decodeCompactTrainingExposure(result.text)).toEqual(JSON.parse(JSON.stringify(result.evidence)));
  if (variant !== 'empty') expect(result.text.split('\n').filter(line => /^D\d+ = /.test(line) && line.includes('Unique')).length).toBe(1);
  if (variant === 'empty') {
    expect(expandCompactExposureTables(result.text)).toContain('~0/~0/-');
    expect(result.text).toContain('Catalog-only laterality');
    expect(decodeCompactTrainingExposure(result.text).catalogLaterality).toHaveLength(3);
  }
  if (variant === 'partial') expect(result.text).toContain('~z');
});

test('private production lossless compaction and section savings', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_COMPACT_AUDIT, 'Requires explicit private output path and existing G.2.3 review artifacts.');
  const directory = path.resolve(process.env.IRONFORGE_COMPACT_AUDIT!);
  expect(path.relative(path.resolve('.'), directory).startsWith('..')).toBe(true);
  const root = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-e1-review/g2-3';
  const backupRaw = fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json', 'utf8');
  expect(createHash('sha256').update(backupRaw).digest('hex').toUpperCase()).toBe('2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
  const backup = JSON.parse(backupRaw);
  const capture = JSON.parse(fs.readFileSync(path.join(root, 'capture-iphone.json'), 'utf8'));
  const originalExport = fs.readFileSync(path.join(root, 'gym-coach-export-final-iphone.txt'), 'utf8');
  const originalExcerpt = fs.readFileSync(path.join(root, 'training-exposure-final-iphone.txt'), 'utf8');
  await boot(page);
  const result = await page.evaluate(async ({ backup, metrics }) => {
    const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const { formatCoachExportText } = await import('/src/lib/coachExport/formatCoachExportText.ts');
    const evidence = buildTrainingExposureEvidence({ ...backup.tables, asOf: Date.parse('2026-11-27T13:51:00Z') });
    return { evidence, excerpt: formatTrainingExposureEvidence(evidence).join('\n'), text: formatCoachExportText({ ...metrics, trainingExposureEvidence: evidence }) };
  }, { backup, metrics: capture.metrics });
  expect(result.evidence).toEqual(capture.metrics.trainingExposureEvidence);
  const decoded = decodeCompactTrainingExposure(result.excerpt);
  expect(decoded).toEqual(JSON.parse(JSON.stringify(result.evidence)));
  expect(decoded.exercises).toHaveLength(287);
  expect(decoded.catalogLaterality).toHaveLength(34);
  const section = (text: string) => text.slice(text.indexOf('\nTraining Exposure\n') + 1, text.indexOf('\nAerobic Base Exposure\n'));
  expect(result.text.replace(section(result.text), '')).toBe(originalExport.replace(section(originalExport), ''));
  const block = (text: string, start: string, end?: string) => text.slice(text.indexOf(start), end ? text.indexOf(end, text.indexOf(start) + start.length) : undefined);
  const size = (text: string) => ({ characters: text.length, bytesUtf8: Buffer.byteLength(text), lines: text.split('\n').length });
  const oldExercise = block(originalExcerpt, 'Canonical exercise evidence', 'Comparison limitations');
  const newExercise = block(result.excerpt, 'Canonical exercise evidence', 'Catalog-only laterality');
  const oldCatalog = block(originalExcerpt, 'Validated persisted catalog laterality', 'Exercise exposure:');
  const newCatalog = block(result.excerpt, 'Catalog-only laterality');
  const report = {
    excerpt: { before: size(originalExcerpt), after: size(result.excerpt) }, export: { before: size(originalExport), after: size(result.text) },
    exerciseTable: { before: size(oldExercise), after: size(newExercise) }, catalogTable: { before: size(oldCatalog), after: size(newCatalog) },
    primaryTables: { before: size(block(originalExcerpt, 'Period boundaries', 'Exercise-level laterality')), after: size(block(result.excerpt, 'Period boundaries', 'Exercise-level laterality')) },
    exerciseRows: { before: capture.metrics.trainingExposureEvidence.exercises.length, after: decoded.exercises.length },
    catalogEntries: { before: 34, after: decoded.catalogLaterality.length }, catalogOnly: result.excerpt.split('Catalog-only laterality (catalog-wide; no period exposure inferred)\n')[1].split('\n').filter((line: string) => /^\| \d+ \|/.test(line)).length,
    diagnosticDefinitions: result.excerpt.split('\n').filter(line => /^D\d+ = /.test(line)).length,
    rolling14AllZeroExerciseRowsRetained: decoded.exercises.filter((e: any) => {
      const p = e.windows.rolling_14_days;
      return p.current.qualifyingSets === 0 && p.current.controlSets === 0 && p.previous?.qualifyingSets === 0 && p.previous.controlSets === 0;
    }).length,
    exactEvidenceRoundTrip: true, unrelatedExportSectionsExact: true,
  };
  expect(report.rolling14AllZeroExerciseRowsRetained).toBe(199);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `gym-coach-export-compact-${info.project.name}.txt`), result.text);
  fs.writeFileSync(path.join(directory, `training-exposure-compact-${info.project.name}.txt`), result.excerpt);
  fs.writeFileSync(path.join(directory, `compaction-review-${info.project.name}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ project: info.project.name, report }));
});
