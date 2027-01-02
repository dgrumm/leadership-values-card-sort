/**
 * Slice 2 simulation checks (locked by David, Dec 25; R4 rewritten with him Dec 31): G2, the
 * config half of G3, the privacy half of G4, R3, R4 and R5 from checks/slice-2.yaml.
 *
 * The simulation runs the real session Durable Object in the Workers test pool. Scripted
 * clients use the app's own sync client (shared/src/protocol/sync.ts) over real sockets, and a
 * seeded scheduler between them delays, drops, duplicates and reorders messages, reconnects
 * clients, restarts the server and moves the clock. Any failing seed replays exactly.
 *
 * The harness (party/src/sim/harness.ts) is the builder's to write. These tests are the
 * planner's and are locked: they decide what "matches" and "invariants hold" mean, so the
 * harness can't grade itself.
 */
import { describe, expect, it } from 'vitest';
import type { SessionState } from '@values-cards/shared';
import { openSim, runSim, type SimClient, type SimOptions, type SimStats } from '../src/sim/harness';


/** What every client should agree on with the server once traffic stops. */
function shared(state: SessionState | null) {
  if (!state) return null;
  const rest: Partial<SessionState> = { ...state };
  delete rest.processedIntents;
  delete rest.processedJoins;
  return rest;
}

function invariants(server: SessionState, clients: SimClient[]): string[] {
  const problems: string[] = [];
  const ids = Object.keys(server.participants);
  // One roster entry per client that joined, never a ghost or a copy after reconnects.
  if (ids.length !== clients.length) problems.push(`roster has ${ids.length} entries for ${clients.length} clients`);
  for (const c of clients) if (!(c.participantId! in server.participants)) problems.push(`${c.label} missing from the roster`);
  // Exactly one facilitator, the creator.
  const facilitators = ids.filter((id) => server.participants[id]!.role === 'facilitator');
  if (facilitators.length !== 1) problems.push(`${facilitators.length} facilitators`);
  // Reveals are final round only, 1 card up to the keep count, distinct deck indices, nothing else.
  const last = server.config.rounds.length;
  for (const [id, byRound] of Object.entries(server.reveals)) {
    for (const [round, snap] of Object.entries(byRound)) {
      if (Number(round) !== last) problems.push(`${id} revealed round ${round}`);
      const keep = server.config.rounds[last - 1]!.keep;
      if (snap.cards.length < 1 || (keep !== 'any' && snap.cards.length > keep)) problems.push(`${id} revealed ${snap.cards.length} cards`);
      if (new Set(snap.cards).size !== snap.cards.length) problems.push(`${id} revealed a card twice`);
    }
  }
  // Nobody's progress went backwards from what their own device last reported.
  for (const c of clients) {
    const p = server.participants[c.participantId!]?.progress;
    if (p && c.local && (p.round < c.local.round || (p.round === c.local.round && p.sorted < c.local.sorted))) {
      problems.push(`${c.label} progress went back: server ${p.round}/${p.sorted}, device ${c.local.round}/${c.local.sorted}`);
    }
  }
  return problems;
}

/**
 * R4 (rewritten Dec 31 with David): 200 games on every push, across 6 kinds of game. More games
 * of one shape only reshuffle the same moves, so the games differ in what can go wrong: group
 * size, a late joiner, a server restart in the middle of faulty traffic, long dropouts with
 * everyone coming back at once, and the facilitator dropping out. Every kind runs with the same
 * random delays, drops, duplicates, reorders and reconnects.
 */
const FAULTS = { delay: 0.3, drop: 0.1, duplicate: 0.1, reorder: 0.2, reconnect: 0.05 };
const KINDS: { name: string; games: number; options: Omit<SimOptions, 'seed' | 'faults'>; happened: (keyof SimStats)[] }[] = [
  { name: 'two players', games: 34, options: { players: 2, steps: 60 }, happened: [] },
  { name: 'twelve players', games: 34, options: { players: 12, steps: 160 }, happened: [] },
  { name: 'two people join after the start', games: 33, options: { players: 4, steps: 80, lateJoiners: 2 }, happened: ['lateJoins'] },
  { name: 'the server restarts in the middle of faulty traffic', games: 33, options: { players: 4, steps: 80, restarts: 1 }, happened: ['restarts'] },
  {
    name: 'long dropouts, then everyone reconnects at once',
    games: 33,
    options: { players: 5, steps: 100, dropouts: { count: 3, steps: 25 }, reconnectAll: true },
    happened: ['dropouts', 'reconnectAlls'],
  },
  { name: 'the facilitator drops out mid-game', games: 33, options: { players: 4, steps: 80, facilitatorDropout: { steps: 30 } }, happened: ['facilitatorDropouts'] },
];

/**
 * N10 (checks/slice-2b.yaml, folded into these games Jan 1 with David): the one refusal a
 * healthy game can hear is a share sent again when the server already has it, which changes
 * nothing on screen. Any other error a client hears fails the game.
 */
const EXPECTED_ERRORS = new Set(['ALREADY_REVEALED']);

describe('R4: every client matches the server once traffic stops, and all invariants hold', () => {
  /** Share sizes the server accepted across every game here (N10). */
  const shareSizes = new Set<number>();

  it('runs 200 games in all', () => {
    expect(KINDS.reduce((n, k) => n + k.games, 0)).toBe(200);
  });

  let firstSeed = 1;
  for (const kind of KINDS) {
    const seeds = { from: firstSeed, to: firstSeed + kind.games - 1 };
    firstSeed += kind.games;
    it(`holds for ${kind.games} games where ${kind.name} (seeds ${seeds.from} to ${seeds.to})`, { timeout: 300_000 }, async () => {
      const failures: string[] = [];
      const totals: Partial<Record<keyof SimStats, number>> = {};
      for (let seed = seeds.from; seed <= seeds.to; seed++) {
        const result = await runSim({ seed, faults: FAULTS, ...kind.options });
        for (const [key, count] of Object.entries(result.stats) as [keyof SimStats, unknown][]) if (typeof count === 'number') totals[key] = (totals[key] ?? 0) + count;
        const server = result.server;
        const problems = invariants(server, result.clients);
        for (const c of result.clients) {
          try {
            expect(shared(c.view())).toEqual(shared(server));
          } catch {
            problems.push(`${c.label} disagrees with the server (version ${c.view()?.version} vs ${server.version})`);
          }
        }
        for (const c of result.clients) {
          for (const error of c.errors) if (!EXPECTED_ERRORS.has(error.code)) problems.push(`${c.label} heard ${error.code} (${error.message})`);
        }
        for (const [size, count] of Object.entries(result.stats.sharesBySize)) if (count > 0) shareSizes.add(Number(size));
        if (problems.length) failures.push(`seed ${seed}: ${problems.join('; ')}`);
      }
      // The faults, and what makes this kind of game what it is, really happened: a scheduler
      // that never drops anything, or a "restart" that never restarts, proves nothing.
      for (const key of ['delayed', 'dropped', 'duplicated', 'reordered', 'reconnects', ...kind.happened] as (keyof SimStats)[]) {
        expect(totals[key] ?? 0, `${key} never happened`).toBeGreaterThan(0);
      }
      expect(failures).toEqual([]);
    });
  }

  it('N10: across these games the server accepted shares of 1, 2 and 3 cards', () => {
    expect([...shareSizes].sort()).toEqual([1, 2, 3]);
  });
});

describe('G2: two players with the same name', () => {
  it('both appear, distinct', async () => {
    const sim = await openSim({ seed: 1 });
    await sim.join('Avery', { creator: true });
    const a = await sim.join('Sam');
    const b = await sim.join('Sam');
    await sim.settle();
    const roster = sim.server().participants;
    expect(a.participantId).not.toEqual(b.participantId);
    expect(Object.values(roster).filter((p) => p.name === 'Sam')).toHaveLength(2);
  });
});

describe('G3: config edits are rejected once the game starts', () => {
  it('rejects updateConfig with LOCKED and leaves the config as it was', async () => {
    const sim = await openSim({ seed: 2 });
    const host = await sim.join('Avery', { creator: true });
    await sim.join('Blake');
    host.send({ type: 'startGame' });
    await sim.settle();
    const before = sim.server().config;
    host.send({ type: 'updateConfig', config: { ...before, title: 'Changed' } });
    await sim.settle();
    expect(host.errors.map((e) => e.code)).toContain('LOCKED');
    expect(sim.server().config).toEqual(before);
  });
});

describe('G4: progress carries counts only', () => {
  it('no message to anyone else holds a card a player sorted', async () => {
    const sim = await openSim({ seed: 3 });
    const host = await sim.join('Avery', { creator: true });
    const blake = await sim.join('Blake');
    host.send({ type: 'startGame' });
    await sim.settle();
    const values = sim.server().config.deck.cards.map((c) => c.value);
    for (let n = 1; n <= 5; n++) blake.send({ type: 'reportProgress', round: 1, sorted: n, kept: n, done: false });
    await sim.settle();
    expect(sim.server().participants[blake.participantId!]!.progress.sorted).toBe(5);
    for (const raw of host.receivedRaw()) {
      const message = JSON.parse(raw);
      delete message.state?.config;
      delete message.patch?.config;
      const text = JSON.stringify(message);
      for (const value of values) expect(text).not.toContain(`"${value}"`);
    }
  });
});

describe('R3: closing the tab and reopening the link an hour later', () => {
  it('resumes where the player was', async () => {
    const sim = await openSim({ seed: 4 });
    const host = await sim.join('Avery', { creator: true });
    const blake = await sim.join('Blake');
    host.send({ type: 'startGame' });
    blake.send({ type: 'reportProgress', round: 2, sorted: 5, kept: 3, done: false });
    await sim.settle();

    blake.disconnect(); // the tab closes; the device keeps its credentials
    await sim.settle();
    expect(sim.server().participants[blake.participantId!]!.connected).toBe(false);
    await sim.clock.advance(60 * 60 * 1000);
    await blake.reconnect();
    await sim.settle();

    const me = sim.server().participants[blake.participantId!]!;
    expect(me.connected).toBe(true);
    expect(me.progress).toMatchObject({ round: 2, sorted: 5, kept: 3 });
    expect(sim.server().phase).toBe('active');
    expect(Object.keys(sim.server().participants)).toHaveLength(2);
    expect(shared(blake.view())).toEqual(shared(sim.server()));
  });
});

describe('R5: the session server restarts mid-game', () => {
  it('restores state from storage, and clients resync', async () => {
    const sim = await openSim({ seed: 5 });
    const host = await sim.join('Avery', { creator: true });
    const blake = await sim.join('Blake');
    host.send({ type: 'startGame' });
    blake.send({ type: 'reportProgress', round: 1, sorted: 7, kept: 4, done: false });
    await sim.settle();
    const before = sim.server();

    await sim.restartServer(); // memory gone, sockets dropped, storage kept
    expect(shared(sim.server())).toEqual(shared({ ...before, version: sim.server().version, participants: sim.server().participants }));
    expect(sim.server().participants[blake.participantId!]!.progress.sorted).toBe(7);

    await host.reconnect();
    await blake.reconnect();
    blake.send({ type: 'reportProgress', round: 1, sorted: 8, kept: 5, done: false });
    await sim.settle();
    for (const c of [host, blake]) expect(shared(c.view())).toEqual(shared(sim.server()));
    expect(sim.server().participants[blake.participantId!]!.progress.sorted).toBe(8);
    expect(sim.server().participants[host.participantId!]!.role).toBe('facilitator');
  });
});
