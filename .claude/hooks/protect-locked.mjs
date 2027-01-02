#!/usr/bin/env node
/**
 * PreToolUse hook (F13, F18). Reads the tool call as JSON on stdin and exits 2 to block it.
 *
 * - Nobody running as the builder or critic may edit approved checks, journey tests, the
 *   lock, or this guard. Changing those takes the owner's approval and a new lock.
 * - The critic may not change code at all: any file-editing tool is blocked, and so is any
 *   shell command that writes, moves, deletes or commits.
 *
 * The role comes from VC_AGENT_ROLE (set by the critic/builder launch scripts) or, for a
 * subagent, from its agent type in the hook input.
 */
import { readFileSync } from 'node:fs';

export const PROTECTED = [/(^|\/)checks\//, /(^|\/)e2e\/journeys\//, /(^|\/)party\/sim\//, /(^|\/)app\/src\/negative\//, /(^|\/)scripts\/verify-lock\.mjs$/, /(^|\/)\.claude\/hooks\//, /(^|\/)\.claude\/settings\.json$/];
const PROTECTED_IN_COMMAND = [/checks\//, /e2e\/journeys\//, /party\/sim\//, /app\/src\/negative\//, /verify-lock\.mjs/, /\.claude\/hooks\//, /\.claude\/settings\.json/];
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const WRITE_IN_SHELL = /(>|\btee\b|\bsed\s+-i|\bmv\b|\bcp\b|\brm\b|\btouch\b|\bgit\s+(commit|push|checkout|switch|restore|reset|apply|am|stash|clean|merge|rebase|cherry-pick)\b|\bpatch\b|--relock)/;

/** Redirections that write nothing in the repo: stderr merges, /dev/null, the critic's own scratch folder. */
function withoutHarmlessRedirects(command) {
  return command.replace(/\d?>&\d/g, '').replace(/\d?>>?\s*\/dev\/null/g, '').replace(/\d?>>?\s*\/tmp\/critic\S*/g, '');
}

export function decide(input, env = process.env) {
  const role = env.VC_AGENT_ROLE || input.agent_type || input.subagent_type || '';
  const tool = input.tool_name;
  const args = input.tool_input ?? {};
  const target = String(args.file_path ?? args.notebook_path ?? args.path ?? '');
  const command = withoutHarmlessRedirects(String(args.command ?? ''));

  if (/critic/i.test(role)) {
    if (EDIT_TOOLS.has(tool)) return { block: true, reason: `The critic can't change code (blocked ${tool} on ${target || 'a file'}).` };
    if (tool === 'Bash' && WRITE_IN_SHELL.test(command)) {
      return { block: true, reason: `The critic can't change code; this shell command writes or commits: ${command}` };
    }
  }
  if (EDIT_TOOLS.has(tool) && PROTECTED.some((re) => re.test(target))) {
    return { block: true, reason: `${target} is locked. Changing approved checks or journey tests needs David's approval and a new lock.` };
  }
  if (tool === 'Bash' && (/--relock/.test(command) || (WRITE_IN_SHELL.test(command) && PROTECTED_IN_COMMAND.some((re) => re.test(command))))) {
    return { block: true, reason: `This command would change a locked file. Changing approved checks or journey tests needs David's approval and a new lock.` };
  }
  return { block: false };
}

if (process.argv[1] && process.argv[1].endsWith('protect-locked.mjs')) {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  const result = decide(input);
  if (result.block) {
    console.error(result.reason);
    process.exit(2);
  }
}
