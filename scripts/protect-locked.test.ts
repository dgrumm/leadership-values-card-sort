// F13 and F18: the hook blocks edits to locked files for everyone, and any code change by the critic.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decide } from '../.claude/hooks/protect-locked.mjs';

const hook = path.resolve(import.meta.dirname, '../.claude/hooks/protect-locked.mjs');
const call = (tool_name: string, tool_input: Record<string, unknown>, agent_type?: string) => ({ tool_name, tool_input, agent_type });

describe('locked files (F13)', () => {
  it('blocks the builder from editing an approved check', () => {
    expect(decide(call('Edit', { file_path: '/repo/checks/slice-0.yaml' }, 'builder'), {}).block).toBe(true);
  });
  it('blocks the builder from editing a journey test', () => {
    expect(decide(call('Write', { file_path: 'e2e/journeys/lobby-hello.spec.ts' }, 'builder'), {}).block).toBe(true);
  });
  it('blocks the builder from relocking or rewriting locked files from the shell', () => {
    expect(decide(call('Bash', { command: 'node scripts/verify-lock.mjs --relock' }, 'builder'), {}).block).toBe(true);
    expect(decide(call('Bash', { command: "sed -i 's/2 s/20 s/' e2e/journeys/lobby-hello.spec.ts" }, 'builder'), {}).block).toBe(true);
  });
  it('lets the builder edit app code', () => {
    expect(decide(call('Edit', { file_path: 'app/src/App.tsx' }, 'builder'), {}).block).toBe(false);
  });
  it('exits 2 with a reason when run as a hook', () => {
    let status = 0;
    let stderr = '';
    try {
      execFileSync('node', [hook], { input: JSON.stringify(call('Edit', { file_path: 'checks/slice-0.yaml' })), stdio: 'pipe', env: { ...process.env, VC_AGENT_ROLE: 'builder' } });
    } catch (error) {
      ({ status, stderr } = error as { status: number; stderr: string });
    }
    expect(status).toBe(2);
    expect(String(stderr)).toMatch(/locked/);
  });
});

describe('critic (F18)', () => {
  it('blocks every file-editing tool', () => {
    for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) expect(decide(call(tool, { file_path: 'app/src/App.tsx' }, 'critic'), {}).block).toBe(true);
  });
  it('blocks shell commands that write, move, delete or commit', () => {
    for (const command of ['echo x > app/src/App.tsx', 'git commit -am fix', 'rm -rf party', 'sed -i s/a/b/ app/src/main.tsx', 'git checkout -- .']) {
      expect(decide(call('Bash', { command }, 'critic'), {}).block, command).toBe(true);
    }
  });
  it('lets the critic read, run tests and write to its own scratch folder', () => {
    for (const command of ['pnpm test:unit 2>&1', 'cat README.md', 'npx playwright test > /tmp/critic/run.log', 'curl -s localhost:8787/api/health > /dev/null']) {
      expect(decide(call('Bash', { command }, 'critic'), {}).block, command).toBe(false);
    }
  });
  it('takes the role from VC_AGENT_ROLE when the agent type is missing', () => {
    expect(decide(call('Edit', { file_path: 'app/src/App.tsx' }), { VC_AGENT_ROLE: 'critic' }).block).toBe(true);
  });
});
