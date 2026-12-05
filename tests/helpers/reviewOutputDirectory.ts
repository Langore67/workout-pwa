import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Explicit destinations are reusable; defaults are unique per worker/run. */
export function reviewOutputDirectory(variable: string, prefix: string): string {
  const configured = process.env[variable];
  const directory = configured ? path.resolve(configured) : fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}
