/** F8 (slice 0, locked): an update two versions ahead triggers a snapshot request. */
import { describe, expect, it } from 'vitest';
import { initialSession } from '../engine/apply-intent.js';
import { ServerMessageSchema } from '../schemas/messages.js';
import { initialSync, receive } from './sync.js';

const config = {
  title: 'Sync test',
  deck: { name: 'Two', source: 'bundled' as const, cards: [{ value: 'A', description: 'a' }, { value: 'B', description: 'b' }] },
  rounds: [{ name: 'Top 1', keep: 1, rank: false }],
  theme: { variant: 'default' },
  facilitated: true,
};
const snapshot = { ...initialSession('ABC234', config), version: 5 };
const P = '22222222-2222-4222-8222-222222222222';
const person = { name: 'Pat', avatarHue: 1, role: 'participant' as const, connected: true, progress: { round: 1, sorted: 0, kept: 0, done: false } };
const send = (msg: unknown) => JSON.stringify(msg);

describe('versioned sync (F8)', () => {
  const synced = receive(initialSync, send({ type: 'state', version: 5, state: snapshot })).sync;

  it('applies the next version', () => {
    const next = receive(synced, send({ type: 'patch', version: 6, patch: { participants: { [P]: person } } }));
    expect(next.reply).toBeUndefined();
    expect(next.sync.session?.version).toBe(6);
    expect(next.sync.session?.participants[P]?.name).toBe('Pat');
  });

  it('asks for a full snapshot when an update arrives two versions ahead, and does not apply it', () => {
    const ahead = receive(synced, send({ type: 'patch', version: 7, patch: { phase: 'active' } }));
    expect(ahead.reply).toEqual({ type: 'resync' });
    expect(ahead.sync.session?.version).toBe(5);
    expect(ahead.sync.session?.phase).toBe('lobby');
    // It asks once, not on every further patch, and the snapshot clears the wait.
    expect(receive(ahead.sync, send({ type: 'patch', version: 8, patch: {} })).reply).toBeUndefined();
    const healed = receive(ahead.sync, send({ type: 'state', version: 8, state: { ...snapshot, version: 8, phase: 'active' } }));
    // Devices never keep the server's replay bookkeeping (N14, slice 2c), so the healed copy has none.
    const forDevice: Partial<typeof snapshot> = { ...snapshot };
    delete forDevice.processedIntents;
    delete forDevice.processedJoins;
    expect(healed.sync).toEqual({ session: { ...forDevice, version: 8, phase: 'active' }, awaitingSnapshot: false });
  });

  it('asks for a snapshot when a patch arrives before any snapshot', () => {
    expect(receive(initialSync, send({ type: 'patch', version: 1, patch: {} })).reply).toEqual({ type: 'resync' });
  });

  it('ignores duplicates and stale snapshots', () => {
    expect(receive(synced, send({ type: 'patch', version: 5, patch: { phase: 'active' } })).sync).toBe(synced);
    expect(receive(synced, send({ type: 'state', version: 4, state: { ...snapshot, version: 4 } })).sync).toBe(synced);
  });

  it('drops anything that fails the schema', () => {
    for (const bad of ['nope', send({ type: 'patch', version: 'six' }), send({ type: 'state', version: 6, state: { code: 'x' } }), send({ type: 'mystery' })]) {
      const r = receive(synced, bad);
      expect(r.sync).toBe(synced);
      expect(r.dropped).toBeTruthy();
    }
  });

  it('every server message shape round-trips through its schema', () => {
    for (const msg of [
      { type: 'welcome', participantId: P, participantToken: 't' },
      { type: 'state', version: 0, state: initialSession('ABC234', config) },
      { type: 'patch', version: 1, patch: { phase: 'active' } },
      { type: 'nudge', text: 'hi' },
      { type: 'error', code: 'X', message: 'y' },
    ]) expect(ServerMessageSchema.safeParse(msg).success).toBe(true);
  });
});

describe('heartbeat (R4)', () => {
  it('a pong from further ahead asks for a snapshot, even while one was already asked for', () => {
    expect(receive(initialSync, JSON.stringify({ type: 'pong', version: 3 })).reply).toEqual({ type: 'resync' });
    const waiting = { session: null, awaitingSnapshot: true };
    expect(receive(waiting, JSON.stringify({ type: 'pong', version: 3 })).reply).toEqual({ type: 'resync' });
  });
});
