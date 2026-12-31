#!/usr/bin/env node
/**
 * F10: runs before `pnpm start`. If the token secret is missing, stop now with a message
 * that names the setting and how to fix it, instead of starting an app that fails on the
 * first click.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MESSAGE =
  'SESSION_TOKEN_SECRET is not set. It signs every player token, so the app will not start without it.\n' +
  '  Local:    pnpm secret:local   (writes party/.dev.vars with a random value)\n' +
  '  Deployed: pnpm --filter @values-cards/party exec wrangler secret put SESSION_TOKEN_SECRET';

/** Returns the secret from the environment or party/.dev.vars, or null if it is missing or too short. */
export function findSecret(root, env = process.env) {
  let value = env.SESSION_TOKEN_SECRET;
  const devVars = path.join(root, 'party', '.dev.vars');
  if (!value && existsSync(devVars)) {
    const line = readFileSync(devVars, 'utf8').split('\n').find((l) => l.trim().startsWith('SESSION_TOKEN_SECRET='));
    value = line?.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
  }
  if (!value || value.length < 16 || value === 'replace-with-a-long-random-value') return null;
  return value;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (!findSecret(root)) {
    console.error(`\n${MESSAGE}\n`);
    process.exit(1);
  }
  if (!existsSync(path.join(root, 'app', 'dist', 'index.html'))) {
    console.error('\nThe page has not been built yet. Run: pnpm build\n');
    process.exit(1);
  }
}
