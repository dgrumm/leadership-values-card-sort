/**
 * Slice 2c checks N12 (the server names its release), N13 (nothing for a connection that
 * hasn't joined) and N14 (no bookkeeping sent to devices), on the real session server.
 *
 * Locked with the slice 2c checks: changing it needs the owner's approval.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- test messages are read loosely; the schema tests cover their shape. */
import { describe, expect, it } from 'vitest';
import { SELF } from 'cloudflare:test';
import { createSession } from '../src/test-helpers';

type Message = Record<string, any>;
const id = () => crypto.randomUUID();
const quiet = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Listener {
  send(message: Record<string, unknown>): void;
  heard: Message[];
  close(): void;
}

async function listen(code: string): Promise<Listener> {
  const response = await SELF.fetch(`http://test/api/session/${code}/ws`, { headers: { Upgrade: 'websocket' } });
  const ws = response.webSocket;
  if (!ws) throw new Error(`expected a websocket upgrade, got ${response.status}`);
  const heard: Message[] = [];
  ws.addEventListener('message', (event) => heard.push(JSON.parse(event.data as string)));
  ws.accept();
  return { send: (message) => ws.send(JSON.stringify(message)), heard, close: () => ws.close() };
}

async function until(socket: Listener, match: (m: Message) => boolean, ms = 2_000, from = 0): Promise<Message> {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = socket.heard.slice(from).find(match);
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`no matching message in ${ms} ms; heard ${JSON.stringify(socket.heard.slice(from).map((m) => m.type))}`);
    await quiet(20);
  }
}

async function join(code: string, name: string, creatorToken?: string) {
  const socket = await listen(code);
  socket.send({ type: 'join', intentId: id(), name, ...(creatorToken ? { creatorToken } : {}) });
  const welcome = await until(socket, (m) => m.type === 'welcome');
  await until(socket, (m) => m.type === 'state');
  return { socket, welcome, token: welcome.participantToken as string, participantId: welcome.participantId as string };
}

describe('N12: the server names the release it runs', () => {
  it('every welcome and pong carries the same non-empty release name', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    host.socket.send({ type: 'ping' });
    const pong = await until(host.socket, (m) => m.type === 'pong');
    expect(typeof host.welcome.build).toBe('string');
    expect(host.welcome.build.length).toBeGreaterThan(0);
    expect(pong.build).toBe(host.welcome.build);
  });
});

describe('N13: a connection that has not joined hears nothing about the session', () => {
  it('no snapshot for a resync, no updates when others join or act, and the full snapshot once it rejoins', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    const blake = await join(code, 'Blake');
    blake.socket.close();

    const stranger = await listen(code);
    stranger.send({ type: 'resync' });
    await quiet(300);
    await join(code, 'Cam');
    host.socket.send({ type: 'startGame', intentId: id(), token: host.token });
    await until(host.socket, (m) => m.type === 'patch' && m.patch.phase === 'active');
    await quiet(300);
    const leaked = stranger.heard.filter((m) => m.type === 'state' || m.type === 'patch');
    expect(leaked).toEqual([]);

    // The same connection, once it proves who it is, gets everything as usual.
    stranger.send({ type: 'rejoin', intentId: id(), token: blake.token });
    const snapshot = await until(stranger, (m) => m.type === 'state');
    expect(snapshot.state.phase).toBe('active');
    expect(Object.keys(snapshot.state.participants)).toHaveLength(3);
  });
});

describe('N14: what the server sends to devices carries none of its own bookkeeping', () => {
  it('no snapshot or update holds the recent-actions or recent-joins lists', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    const blake = await join(code, 'Blake');
    host.socket.send({ type: 'startGame', intentId: id(), token: host.token });
    blake.socket.send({ type: 'reportProgress', intentId: id(), token: blake.token, round: 1, sorted: 1, kept: 1, done: false, total: 40, seq: 1 });
    await until(host.socket, (m) => m.type === 'patch' && !!m.patch.participants?.[blake.participantId]);
    host.socket.send({ type: 'resync' });
    await until(host.socket, (m) => m.type === 'state', 2_000, host.socket.heard.length);
    await quiet(200);
    for (const socket of [host.socket, blake.socket]) {
      for (const message of socket.heard) {
        const body = message.type === 'state' ? message.state : message.type === 'patch' ? message.patch : null;
        if (!body) continue;
        expect(body).not.toHaveProperty('processedIntents');
        expect(body).not.toHaveProperty('processedJoins');
      }
    }
  });
});
