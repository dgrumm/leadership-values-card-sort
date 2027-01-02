#!/usr/bin/env node
/**
 * F13: approved checks and journey tests are locked.
 *
 * checks/LOCK.json records a SHA-256 for every locked file, plus who approved the lock.
 * This script fails if a locked file changed, went missing, or if a file sits under a
 * locked folder (checks/, e2e/journeys/) without being in the lock. CI runs it on every
 * push and pull request, so a change without a new approved lock can't go green.
 *
 * Usage:
 *   node scripts/verify-lock.mjs [repoRoot]            verify (exit 1 on any problem)
 *   node scripts/verify-lock.mjs --relock --approved-by "David" --note "why"
 *        rewrite the lock after the owner approved a change. The builder and critic are
 *        blocked from running this by .claude/hooks/protect-locked.mjs.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LOCKED_DIRS = ['checks', 'e2e/journeys', 'party/sim', 'app/src/negative'];
export const LOCK_FILE = 'checks/LOCK.json';

function walk(root, dir, out = []) {
  const full = path.join(root, dir);
  if (!existsSync(full)) return out;
  for (const entry of readdirSync(full)) {
    const rel = path.posix.join(dir, entry);
    if (statSync(path.join(root, rel)).isDirectory()) walk(root, rel, out);
    else if (rel !== LOCK_FILE) out.push(rel);
  }
  return out;
}

export function hashFile(root, rel) {
  return createHash('sha256').update(readFileSync(path.join(root, rel))).digest('hex');
}

export function lockedFiles(root) {
  return LOCKED_DIRS.flatMap((dir) => walk(root, dir)).sort();
}

/** Returns a list of human-readable problems; empty means the lock holds. */
export function verifyLock(root) {
  const lockPath = path.join(root, LOCK_FILE);
  if (!existsSync(lockPath)) return [`${LOCK_FILE} is missing`];
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const problems = [];
  for (const [rel, expected] of Object.entries(lock.files ?? {})) {
    if (!existsSync(path.join(root, rel))) problems.push(`${rel} is locked but missing`);
    else if (hashFile(root, rel) !== expected) problems.push(`${rel} changed since it was locked (needs the owner's approval and a new lock)`);
  }
  for (const rel of lockedFiles(root)) {
    if (!(rel in (lock.files ?? {}))) problems.push(`${rel} is in a locked folder but not in the lock (needs the owner's approval)`);
  }
  return problems;
}

function relock(root, approvedBy, note) {
  if (!approvedBy) throw new Error('--approved-by is required');
  const files = Object.fromEntries(lockedFiles(root).map((rel) => [rel, hashFile(root, rel)]));
  const lockPath = path.join(root, LOCK_FILE);
  const previous = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : { history: [] };
  const entry = { approvedBy, at: new Date().toISOString(), note: note ?? '' };
  const lock = { approvedBy, files, history: [...(previous.history ?? []), entry] };
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  return files;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(name);
    return i === -1 ? undefined : args[i + 1];
  };
  const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const root = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : defaultRoot;
  if (args.includes('--relock')) {
    const files = relock(root, flag('--approved-by'), flag('--note'));
    console.log(`Locked ${Object.keys(files).length} files.`);
  } else {
    const problems = verifyLock(root);
    if (problems.length) {
      console.error('Lock check failed:');
      for (const p of problems) console.error(`  - ${p}`);
      process.exit(1);
    }
    console.log('Lock holds: approved checks and journey tests are unchanged.');
  }
}
