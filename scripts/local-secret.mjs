#!/usr/bin/env node
/**
 * Writes party/.dev.vars with a random SESSION_TOKEN_SECRET for local runs.
 * Leaves an existing file alone. The file is gitignored and never committed.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'party', '.dev.vars');
if (existsSync(file)) {
  console.log('party/.dev.vars already exists; left it as it is.');
} else {
  writeFileSync(file, `SESSION_TOKEN_SECRET=${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
  console.log('Wrote party/.dev.vars with a random SESSION_TOKEN_SECRET.');
}
