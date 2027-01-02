// F13: an unapproved change to the locked checks or journey tests fails.
import { cpSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { verifyLock } from './verify-lock.mjs';

const root = path.resolve(import.meta.dirname, '..');
let copy = '';
function copyLockedFiles() {
  copy = mkdtempSync(path.join(tmpdir(), 'vc-lock-'));
  for (const dir of ['checks', 'e2e/journeys', 'party/sim', 'app/src/negative']) cpSync(path.join(root, dir), path.join(copy, dir), { recursive: true });
  return copy;
}
afterEach(() => copy && rmSync(copy, { recursive: true, force: true }));

describe('verify-lock (F13)', () => {
  it('passes on the repo as approved', () => {
    expect(verifyLock(root)).toEqual([]);
  });

  it('fails when an approved check is edited', () => {
    const dir = copyLockedFiles();
    appendFileSync(path.join(dir, 'checks/slice-0.yaml'), '\n# quietly loosened\n');
    expect(verifyLock(dir).join(' ')).toMatch(/checks\/slice-0.yaml/);
  });

  it('fails when a journey test is edited', () => {
    const dir = copyLockedFiles();
    appendFileSync(path.join(dir, 'e2e/journeys/lobby-hello.spec.ts'), '\ntest.skip();\n');
    expect(verifyLock(dir).join(' ')).toMatch(/lobby-hello.spec.ts/);
  });

  it('fails when a new unapproved file appears in a locked folder', () => {
    const dir = copyLockedFiles();
    writeFileSync(path.join(dir, 'e2e/journeys/extra.spec.ts'), 'export {};\n');
    expect(verifyLock(dir).join(' ')).toMatch(/extra.spec.ts/);
  });
});
