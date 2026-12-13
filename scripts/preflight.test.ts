/** F10: starting without the token secret stops with a message naming the setting and the fix. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MESSAGE, findSecret } from './preflight.mjs';

function fakeRepo(devVars?: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'vc-preflight-'));
  mkdirSync(path.join(root, 'party'));
  mkdirSync(path.join(root, 'app', 'dist'), { recursive: true });
  writeFileSync(path.join(root, 'app', 'dist', 'index.html'), '<!doctype html>');
  if (devVars !== undefined) writeFileSync(path.join(root, 'party', '.dev.vars'), devVars);
  return root;
}

describe('preflight (F10)', () => {
  it('finds no secret when .dev.vars is missing, still the example value, or too short', () => {
    expect(findSecret(fakeRepo(), {})).toBeNull();
    expect(findSecret(fakeRepo('SESSION_TOKEN_SECRET=replace-with-a-long-random-value\n'), {})).toBeNull();
    expect(findSecret(fakeRepo('SESSION_TOKEN_SECRET=short\n'), {})).toBeNull();
    expect(findSecret(fakeRepo('SESSION_TOKEN_SECRET=a-long-enough-random-value-123\n'), {})).toBe('a-long-enough-random-value-123');
  });

  it('the real script exits 1 and prints the setting name and both fixes', () => {
    const script = path.resolve(import.meta.dirname, 'preflight.mjs');
    const env = { ...process.env };
    delete env['SESSION_TOKEN_SECRET'];
    // Run against a copy with no .dev.vars by pointing at a temp repo that holds the script.
    const root = fakeRepo();
    mkdirSync(path.join(root, 'scripts'));
    writeFileSync(path.join(root, 'scripts', 'preflight.mjs'), readFileSync(script));
    const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'preflight.mjs')], { env, encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(MESSAGE);
    expect(run.stderr).toContain('SESSION_TOKEN_SECRET');
    expect(run.stderr).toContain('pnpm secret:local');
  });
});
