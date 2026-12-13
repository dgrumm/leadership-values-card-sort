/**
 * F12: a journey test that takes a shortcut fails the lint.
 * F7: a screen that reads a saved flag fails the lint.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });

async function lintAs(fixture: string, pretendPath: string) {
  const code = readFileSync(path.join(root, 'scripts/fixtures', fixture), 'utf8');
  const [result] = await eslint.lintText(code, { filePath: path.join(root, pretendPath) });
  return result!.messages.map((m) => m.message);
}

describe('journey shortcut lint (F12)', () => {
  it('fails a journey test that uses the API, test hooks or dev-only buttons', async () => {
    const messages = await lintAs('journey-shortcuts/takes-shortcuts.journey.txt', 'e2e/journeys/takes-shortcuts.spec.ts');
    const has = (re: RegExp) => messages.some((m) => re.test(m));
    expect(has(/request fixture/)).toBe(true);
    expect(has(/call the API directly \(page.request/)).toBe(true);
    expect(has(/call the API directly \(fetch\)/)).toBe(true);
    expect(has(/reach into the page/)).toBe(true);
    expect(has(/dev-only or test-only/)).toBe(true);
    expect(has(/not by test id/)).toBe(true);
    expect(has(/import app internals/)).toBe(true);
  });

  it('passes the real journey tests', async () => {
    const results = await eslint.lintFiles(['e2e/journeys']);
    expect(results.length).toBeGreaterThan(0);
    expect(results.flatMap((r) => r.messages.map((m) => `${r.filePath}: ${m.message}`))).toEqual([]);
  });
});

describe('screen flag lint (F7)', () => {
  it('fails a screen that reads storage or the address bar', async () => {
    const messages = await lintAs('screen-flags/reads-a-flag.screen.txt', 'app/src/screens/Lobby.tsx');
    expect(messages.some((m) => /Only session\/credentials.ts may use storage/.test(m))).toBe(true);
    expect(messages.some((m) => /never the address bar/.test(m))).toBe(true);
  });
});
