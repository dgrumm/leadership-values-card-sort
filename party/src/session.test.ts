import { describe, expect, it } from 'vitest';
import { SELF, env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { ServerMessageSchema, type SessionState } from '@values-cards/shared';
import { connect, createSession } from './test-helpers';
import type { Env } from './env';

const testEnv = env as unknown as Env;
const stubFor = (code: string) => testEnv.Session.get(testEnv.Session.idFromName(code));
const id = () => crypto.randomUUID();

async function join(code: string, name: string, creatorToken?: string) {
  const socket = await connect(code);
  socket.send({ type: 'join', intentId: id(), name, ...(creatorToken ? { creatorToken } : {}) });
  const welcome = await socket.next();
  const snapshot = await socket.next();
  return { socket, welcome, snapshot };
}

describe('one origin', () => {
  it('serves the API at /api and never proxies anywhere else', async () => {
    const health = await SELF.fetch('http://test/api/health');
    expect(await health.json()).toEqual({ ok: true });
    expect((await SELF.fetch('http://test/api/nope')).status).toBe(404);
  });
});

describe('session protocol', () => {
  it('welcomes a joiner, sends a versioned snapshot, and tells everyone else with the next version', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    expect(host.welcome.type).toBe('welcome');
    expect(host.snapshot).toMatchObject({ type: 'state', version: 1 });
    expect(host.snapshot.state.participants[host.welcome.participantId].role).toBe('facilitator');
    await host.socket.next(); // the broadcast patch for the host's own join, version 1 (a duplicate for the host)

    const guest = await join(code, 'Blake');
    expect(guest.snapshot.version).toBe(2);
    const seenByHost = await host.socket.next();
    expect(seenByHost).toMatchObject({ type: 'patch', version: 2 });
    expect(Object.values(seenByHost.patch.participants as Record<string, { name: string }>)[0]!.name).toBe('Blake');
    expect(guest.snapshot.state.participants[guest.welcome.participantId].role).toBe('participant');
  });

  it('answers a resync request with a full snapshot, and every message it sends passes the schema', async () => {
    const { code } = await createSession();
    const a = await join(code, 'Avery');
    await a.socket.next();
    a.socket.send({ type: 'resync' });
    const snap = await a.socket.next();
    expect(snap).toMatchObject({ type: 'state', version: 1 });
    for (const msg of [a.welcome, a.snapshot, snap]) expect(ServerMessageSchema.safeParse(msg).success).toBe(true);
  });

  it('rejects messages that fail the schema and intents without a valid token', async () => {
    const { code } = await createSession();
    const socket = await connect(code);
    socket.send({ type: 'join', intentId: 'not-a-uuid', name: 'X' });
    expect(await socket.next()).toMatchObject({ type: 'error', code: 'INVALID_INTENT' });
    socket.send({ type: 'startGame', intentId: id() });
    expect(await socket.next()).toMatchObject({ type: 'error', code: 'AUTH' });
  });

  it('ignores a client claiming to be the facilitator without the creator token', async () => {
    const { code } = await createSession();
    const { snapshot, welcome } = await join(code, 'Sneaky', 'forged-token');
    expect(snapshot.state.participants[welcome.participantId].role).toBe('participant');
  });

  it('expires after its alarm: everything personal is gone and late messages hear "expired"', async () => {
    const { code } = await createSession();
    const a = await join(code, 'Avery');
    await a.socket.next();
    await runDurableObjectAlarm(stubFor(code));
    const stored = await runInDurableObject(stubFor(code), (_i, state) => state.storage.get<SessionState>('state'));
    expect(stored?.phase).toBe('expired');
    expect(stored?.participants).toEqual({});
    const late = await connect(code);
    late.send({ type: 'join', intentId: id(), name: 'Late' });
    expect(await late.next()).toMatchObject({ type: 'error', code: 'EXPIRED' });
  });
});

describe('sharing fewer cards than the final round keeps (David, Dec 31)', () => {
  it('two players who finish with 1 and 2 cards both share, and each sees the other', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    await host.socket.next(); // the patch for the host's own join
    const guest = await join(code, 'Blake');
    await host.socket.next(); // the guest's join, seen by the host
    await guest.socket.next(); // and by the guest
    const hostToken = host.welcome.participantToken as string;
    const guestToken = guest.welcome.participantToken as string;

    host.socket.send({ type: 'startGame', intentId: id(), token: hostToken });
    await host.socket.next();
    await guest.socket.next();

    host.socket.send({ type: 'reveal', intentId: id(), token: hostToken, round: 3, snapshot: { cards: [5], ranked: true, revealedAt: 1 } });
    const hostSees = await host.socket.next();
    const guestSees = await guest.socket.next();
    for (const message of [hostSees, guestSees]) {
      expect(message.type).toBe('patch');
      expect(message.patch.reveals[host.welcome.participantId][3].cards).toEqual([5]);
    }

    guest.socket.send({ type: 'reveal', intentId: id(), token: guestToken, round: 3, snapshot: { cards: [7, 2], ranked: true, revealedAt: 2 } });
    for (const socket of [host.socket, guest.socket]) {
      const message = await socket.next();
      expect(message.type).toBe('patch');
      expect(message.patch.reveals[guest.welcome.participantId][3].cards).toEqual([7, 2]);
    }
  });

  it('still refuses more cards than the final round keeps', async () => {
    const { code, creatorToken } = await createSession();
    const host = await join(code, 'Avery', creatorToken);
    await host.socket.next();
    const token = host.welcome.participantToken as string;
    host.socket.send({ type: 'startGame', intentId: id(), token });
    await host.socket.next();
    host.socket.send({ type: 'reveal', intentId: id(), token, round: 3, snapshot: { cards: [1, 2, 3, 4], ranked: true, revealedAt: 1 } });
    expect(await host.socket.next()).toMatchObject({ type: 'error', code: 'KEEP_COUNT_MISMATCH' });
  });
});
