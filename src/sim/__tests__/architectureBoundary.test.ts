// @types/node is not a project dependency; node: built-ins are provided by the Vitest runtime.
// @ts-ignore
import { readdirSync, readFileSync } from 'node:fs';
// @ts-ignore
import { join, relative } from 'node:path';
// @ts-ignore
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const simDir = join(fileURLToPath(import.meta.url), '..', '..');

function collectSimTsFiles(dir: string): string[] {
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__') continue;
        walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
        files.push(full);
      }
    }
  };
  walk(dir);
  return files;
}

const simFiles = collectSimTsFiles(simDir);

const storageWordRe = /\b(localStorage|sessionStorage)\b/;
const forbiddenImportRe =
  /from\s+['"](phaser|\.\.\/render\/|\.\.\/ui\/)|import\s*\(\s*['"](phaser|\.\.\/render\/|\.\.\/ui\/)/;

function stripComments(src: string): string {
  return src.replace(/\/\/[^\n\r]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('src/sim architecture boundary', () => {
  it('contains no localStorage or sessionStorage references in non-test files', () => {
    const offending: string[] = [];
    for (const file of simFiles) {
      const rel = relative(simDir, file);
      const stripped = stripComments(readFileSync(file, 'utf8'));
      if (storageWordRe.test(stripped)) offending.push(rel);
    }
    if (offending.length > 0) {
      throw new Error(
        `src/sim files must not reference localStorage/sessionStorage:\n  ${offending.join('\n  ')}`,
      );
    }
    expect(offending).toEqual([]);
  });

  it('imports no phaser, render, or ui modules from non-test files', () => {
    const offending: string[] = [];
    for (const file of simFiles) {
      const rel = relative(simDir, file);
      if (forbiddenImportRe.test(readFileSync(file, 'utf8'))) offending.push(rel);
    }
    if (offending.length > 0) {
      throw new Error(
        `src/sim files must not import phaser/render/ui:\n  ${offending.join('\n  ')}`,
      );
    }
    expect(offending).toEqual([]);
  });
});
