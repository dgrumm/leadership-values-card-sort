#!/usr/bin/env node
/**
 * F17: a critic verdict that says "pass" without evidence is rejected.
 *
 * A verdict is a JSON file the critic writes for each check or bug it judged:
 *   { "check": "F14", "verdict": "pass" | "fail", "target": "<build or commit>",
 *     "steps": ["what it did, in order", ...],
 *     "evidence": [{ "kind": "screenshot" | "trace" | "log" | "video", "path": "..." }, ...],
 *     "observed": "what it saw" }
 *
 * Every verdict needs the steps it took and what it observed. A pass also needs at least one
 * piece of evidence whose file exists. A fail needs what it expected and what it saw instead.
 *
 * Usage: node scripts/verify-verdict.mjs <verdict.json> [...more]
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const EVIDENCE_KINDS = new Set(['screenshot', 'trace', 'log', 'video']);

export function checkVerdict(verdict, baseDir = process.cwd()) {
  const problems = [];
  if (!verdict || typeof verdict !== 'object') return ['The verdict is not a JSON object.'];
  if (typeof verdict.check !== 'string' || !verdict.check) problems.push('It does not say which check or bug it judged.');
  if (verdict.verdict !== 'pass' && verdict.verdict !== 'fail') problems.push('Its verdict must be "pass" or "fail".');
  if (typeof verdict.target !== 'string' || !verdict.target) problems.push('It does not say which build or commit it judged.');
  if (!Array.isArray(verdict.steps) || verdict.steps.filter((s) => typeof s === 'string' && s.trim()).length === 0) problems.push('It lists no steps.');
  if (typeof verdict.observed !== 'string' || !verdict.observed.trim()) problems.push('It does not say what it observed.');

  const evidence = Array.isArray(verdict.evidence) ? verdict.evidence : [];
  const real = evidence.filter((e) => e && EVIDENCE_KINDS.has(e.kind) && typeof e.path === 'string' && existsSync(path.resolve(baseDir, e.path)));
  if (verdict.verdict === 'pass' && real.length === 0) problems.push('A pass needs at least one screenshot, trace, log or video that exists.');
  for (const e of evidence) {
    if (!e || !EVIDENCE_KINDS.has(e.kind)) problems.push(`Unknown evidence kind: ${JSON.stringify(e?.kind)}.`);
    else if (typeof e.path !== 'string' || !existsSync(path.resolve(baseDir, e.path))) problems.push(`Evidence file is missing: ${e.path}.`);
  }
  if (verdict.verdict === 'fail' && (typeof verdict.expected !== 'string' || !verdict.expected.trim())) problems.push('A fail needs what it expected to see.');
  return problems;
}

if (process.argv[1] && process.argv[1].endsWith('verify-verdict.mjs')) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('Usage: node scripts/verify-verdict.mjs <verdict.json> [...more]');
    process.exit(1);
  }
  let failed = false;
  for (const file of files) {
    let verdict;
    try {
      verdict = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      console.error(`${file}: not readable JSON (${error.message})`);
      failed = true;
      continue;
    }
    const problems = checkVerdict(verdict, path.dirname(path.resolve(file)));
    if (problems.length) {
      failed = true;
      console.error(`${file}: rejected\n  - ${problems.join('\n  - ')}`);
    } else console.log(`${file}: accepted (${verdict.check} ${verdict.verdict})`);
  }
  process.exit(failed ? 1 : 0);
}
