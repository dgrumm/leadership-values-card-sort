/* eslint-disable @typescript-eslint/no-explicit-any -- test messages are read loosely; the schema tests cover their shape. */
import { SELF } from 'cloudflare:test';

export async function createSession(): Promise<{ code: string; creatorToken: string }> {
  const response = await SELF.fetch('http://test/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (response.status !== 200) throw new Error(`createSession failed: ${response.status} ${await response.text()}`);
  return response.json();
}

export interface TestSocket {
  send(message: Record<string, unknown>): void;
  next(): Promise<Record<string, any>>;
  close(): void;
}

/** A socket that buffers every message from the moment it opens, so next() never races delivery. */
export async function connect(code: string): Promise<TestSocket> {
  const response = await SELF.fetch(`http://test/api/session/${code}/ws`, { headers: { Upgrade: 'websocket' } });
  const ws = response.webSocket;
  if (!ws) throw new Error(`expected a websocket upgrade, got ${response.status}`);
  const queue: Record<string, any>[] = [];
  const waiters: Array<() => void> = [];
  ws.addEventListener('message', (event) => {
    queue.push(JSON.parse(event.data as string));
    waiters.splice(0).forEach((resolve) => resolve());
  });
  ws.accept();
  return {
    send: (message) => ws.send(JSON.stringify(message)),
    async next() {
      while (queue.length === 0) await new Promise<void>((resolve) => waiters.push(resolve));
      return queue.shift()!;
    },
    close: () => ws.close(),
  };
}
