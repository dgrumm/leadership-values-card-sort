// F17: the verdict checker rejects a pass with no evidence.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkVerdict } from './verify-verdict.mjs';

const fixtures = path.join(import.meta.dirname, 'fixtures/verdicts');
const run = (file: string) => {
  try {
    return { code: 0, out: execFileSync('node', [path.join(import.meta.dirname, 'verify-verdict.mjs'), path.join(fixtures, file)], { encoding: 'utf8', stdio: 'pipe' }) };
  } catch (error) {
    const e = error as { status: number; stderr: string };
    return { code: e.status, out: e.stderr };
  }
};

describe('verify-verdict (F17)', () => {
  it('rejects a pass with no evidence', () => {
    const result = run('pass-without-evidence.json');
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/A pass needs at least one screenshot, trace, log or video/);
  });

  it('accepts a pass whose evidence exists', () => {
    expect(run('pass-with-evidence.json').code).toBe(0);
  });

  it('rejects evidence that points at a missing file', () => {
    const problems = checkVerdict({ check: 'F14', verdict: 'pass', target: 'x', steps: ['a'], observed: 'b', evidence: [{ kind: 'screenshot', path: 'nope.png' }] }, fixtures);
    expect(problems.join(' ')).toMatch(/missing: nope.png/);
  });

  it('rejects a fail that does not say what it expected', () => {
    const problems = checkVerdict({ check: 'BUG-1', verdict: 'fail', target: 'x', steps: ['a'], observed: 'b', evidence: [] }, fixtures);
    expect(problems.join(' ')).toMatch(/expected/);
  });
});
