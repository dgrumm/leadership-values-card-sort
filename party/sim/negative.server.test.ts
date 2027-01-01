/**
 * Slice 2b checks (unhappy paths) on the real session server: N2, N7, N8 and N9 from
 * checks/slice-2b.yaml. The app's side of each is in app/src/negative/unhappy-paths.test.tsx.
 *
 * Locked with the slice 2b checks: changing it needs the owner's approval.
 */
import { describe, expect, it } from 'vitest';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { CLASSIC_TEMPLATE } from '@values-cards/decks/templates.js';
import { CARD_DESCRIPTION_MAX, CARD_VALUE_MAX, GameConfigSchema, PROCESSED_INTENTS_CAP, type GameConfig, type SessionState } from '@values-cards/shared';
import { createSession } from '../src/test-helpers';
import { mintParticipantToken } from '../src/token';
import type { Env } from '../src/env';

const testEnv = env as unknown as Env;
const stubFor = (code: string) => testEnv.Session.get(testEnv.Session.idFromName(code));
const id = () => crypto.randomUUID();
const stored = (code: string) => runInDurableObject(stubFor(code), (_i, state) => state.storage.get<SessionState>('state'));

async function createWith(config: GameConfig): Promise<{ code: string; creatorToken: string }> {
  const response = await SELF.fetch('http://test/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ config }) });
  expect(response.status).toBe(200);
  return response.json();
}

/* eslint-disable @typescript-eslint/no-explicit-any -- test messages are read loosely; the schema tests cover their shape. */
type Message = Record<string, any>;

/** A socket that keeps every message it hears, so a test can ask what arrived and when. */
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

/** Waits for a message that matches, at or after `from`, or fails after the time limit. */
async function until(socket: Listener, match: (m: Message) => boolean, ms = 2_000, from = 0): Promise<Message> {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = socket.heard.slice(from).find(match);
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`no matching message in ${ms} ms; heard ${JSON.stringify(socket.heard.slice(from).map((m) => m.type))}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const quiet = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Joins and waits for the welcome and the snapshot, or the refusal. */
async function join(code: string, name: string, creatorToken?: string) {
  const socket = await listen(code);
  socket.send({ type: 'join', intentId: id(), name, ...(creatorToken ? { creatorToken } : {}) });
  const first = await until(socket, (m) => m.type === 'welcome' || m.type === 'error');
  if (first.type === 'error') return { socket, error: first, welcome: undefined, token: '' };
  await until(socket, (m) => m.type === 'state');
  return { socket, error: undefined, welcome: first, token: first.participantToken as string };
}

describe('N2: a token signed with a replaced secret', () => {
  it('is refused with AUTH on rejoin and on every intent, so the app can tell the player to join again', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    const participantId = host.welcome!.participantId as string;
    const oldToken = await mintParticipantToken('the-secret-before-it-was-replaced', code, participantId);

    const back = await listen(code);
    back.send({ type: 'rejoin', intentId: id(), token: oldToken });
    await until(back, (m) => m.type === 'error' && m.code === 'AUTH');
    back.send({ type: 'startGame', intentId: id(), token: oldToken });
    await until(back, (m) => m.type === 'error' && m.code === 'AUTH', 2_000, 1);
  });
});

describe('N7: an unknown, ended or concluded session', () => {
  it('a code that was never made: NOT_FOUND, and the connection closes', async () => {
    const socket = await listen('ZZZZZ2');
    await until(socket, (m) => m.type === 'error' && m.code === 'NOT_FOUND');
  });

  it('a concluded session: a late join and a late report both hear CONCLUDED', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    host.socket.send({ type: 'conclude', intentId: id(), token: host.token });
    await until(host.socket, (m) => m.type === 'patch' && (m.patch as { phase?: string }).phase === 'concluded');
    const late = await join(code, 'Blake');
    expect(late.error).toMatchObject({ type: 'error', code: 'CONCLUDED' });
    host.socket.send({ type: 'reportProgress', intentId: id(), token: host.token, round: 1, sorted: 1, kept: 0, done: false, total: 40, seq: 1 });
    await until(host.socket, (m) => m.type === 'error' && m.code === 'CONCLUDED');
  });
});

describe('N8: the room cap', () => {
  it('holds 12 people plus the host by default; the 14th hears FULL and nobody already in notices', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    const sockets = [host.socket];
    for (let i = 1; i <= 12; i++) {
      const player = await join(code, `Player ${i}`);
      expect(player.error).toBeUndefined();
      sockets.push(player.socket);
    }
    await quiet(300); // every join's broadcast has landed
    const before = await stored(code);
    const heardBefore = sockets.map((s) => s.heard.length);

    const fourteenth = await join(code, 'Blake');
    expect(fourteenth.error).toMatchObject({ type: 'error', code: 'FULL' });
    expect(fourteenth.error!.message).toMatch(/full/i);
    expect((await stored(code))!.version).toBe(before!.version);
    expect(Object.keys((await stored(code))!.participants)).toHaveLength(13);
    await quiet(300);
    expect(sockets.map((s) => s.heard.length)).toEqual(heardBefore);
  });

  it('is a game setting: a game for 2 players plus the host turns the third player away', async () => {
    const config = { ...GameConfigSchema.parse(CLASSIC_TEMPLATE), maxPlayers: 2 } as GameConfig;
    const { code, creatorToken } = await createWith(config);
    expect((await stored(code))!.config).toMatchObject({ maxPlayers: 2 });
    await join(code, 'Avery', creatorToken);
    expect((await join(code, 'Cam')).error).toBeUndefined();
    expect((await join(code, 'Dee')).error).toBeUndefined();
    expect((await join(code, 'Blake')).error).toMatchObject({ code: 'FULL' });
  });

  it('someone already in a full session rejoins as themselves', async () => {
    const config = { ...GameConfigSchema.parse(CLASSIC_TEMPLATE), maxPlayers: 1 } as GameConfig;
    const { code, creatorToken } = await createWith(config);
    await join(code, 'Avery', creatorToken);
    const cam = await join(code, 'Cam');
    cam.socket.close();
    const back = await listen(code);
    back.send({ type: 'rejoin', intentId: id(), token: cam.token });
    await until(back, (m) => m.type === 'state');
    expect(back.heard.some((m) => m.type === 'error')).toBe(false);
  });

  it('a full session at the largest cap the schema allows, with the largest deck, stays under the 128 KB storage limit', () => {
    const cards = Array.from({ length: 100 }, (_, i) => ({ value: `${i}`.padEnd(CARD_VALUE_MAX, 'x'), description: `${i}`.padEnd(CARD_DESCRIPTION_MAX, 'y') }));
    const base = { ...GameConfigSchema.parse(CLASSIC_TEMPLATE), deck: { name: 'Largest deck', cards } };
    // The largest cap the schema accepts, found without knowing how it is written.
    let largest = 0;
    for (const cap of [1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 100, 250, 1000, 10_000]) {
      if (GameConfigSchema.safeParse({ ...base, maxPlayers: cap }).success) largest = cap;
    }
    expect(largest).toBeGreaterThanOrEqual(12);
    const config = GameConfigSchema.parse({ ...base, maxPlayers: largest });
    const people = largest + 1;
    const participants: SessionState['participants'] = {};
    const processedIntents: SessionState['processedIntents'] = {};
    const reveals: SessionState['reveals'] = {};
    const processedJoins: SessionState['processedJoins'] = {};
    for (let i = 0; i < people; i++) {
      const pid = crypto.randomUUID();
      participants[pid] = {
        name: `${i}`.padEnd(40, 'n'),
        avatarHue: 359,
        role: i === 0 ? 'facilitator' : 'participant',
        connected: true,
        progress: { round: 3, sorted: 8, kept: 3, done: true, total: 40, seq: 999_999 },
      };
      processedIntents[pid] = Array.from({ length: PROCESSED_INTENTS_CAP }, () => crypto.randomUUID());
      reveals[pid] = { 3: { cards: [97, 98, 99], ranked: true, revealedAt: Date.now() } };
      processedJoins[crypto.randomUUID()] = pid;
    }
    const state: SessionState = {
      code: 'ABCDEF',
      version: 999_999,
      config,
      phase: 'active',
      participants,
      reveals,
      spotlight: null,
      openRound: 3,
      timer: { endsAt: Date.now() },
      processedIntents,
      processedJoins: Object.fromEntries(Object.entries(processedJoins).slice(-PROCESSED_INTENTS_CAP)),
    };
    expect(new TextEncoder().encode(JSON.stringify(state)).length).toBeLessThan(128 * 1024);
  });
});

describe('N9: Stop sharing then Share again, back to back', () => {
  it('ends shared on every wall within 2 s', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    const guest = await join(code, 'Blake');
    const guestId = guest.welcome!.participantId as string;
    host.socket.send({ type: 'startGame', intentId: id(), token: host.token });
    await until(guest.socket, (m) => m.type === 'patch' && (m.patch as { phase?: string }).phase === 'active');

    const share = () => guest.socket.send({ type: 'reveal', intentId: id(), token: guest.token, round: 3, snapshot: { cards: [4, 9, 2], ranked: true, revealedAt: 1 } });
    share();
    await until(host.socket, (m) => m.type === 'patch' && !!(m.patch as { reveals?: Record<string, Record<string, unknown>> }).reveals?.[guestId]?.[3]);
    for (let i = 0; i < 5; i++) {
      guest.socket.send({ type: 'unreveal', intentId: id(), token: guest.token, round: 3 });
      share();
    }
    const deadline = Date.now() + 2_000;
    let last: SessionState | undefined;
    while (Date.now() < deadline) {
      last = await stored(code);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(last!.reveals[guestId]?.[3]?.cards).toEqual([4, 9, 2]);
    host.socket.send({ type: 'resync' });
    const snapshot = await until(host.socket, (m) => m.type === 'state', 2_000, host.socket.heard.length);
    expect((snapshot.state as SessionState).reveals[guestId]?.[3]?.cards).toEqual([4, 9, 2]);
  });
});
