/**
 * Slice 2b check N10 (unhappy paths) in the simulation: across the same 6 kinds of game as R4,
 * no client hears an error it shouldn't, and players share 1, 2 and 3 cards. R4 itself
 * (group.sim.test.ts) is unchanged; this file adds what R4 doesn't look at: the errors.
 *
 * Locked with the slice 2b checks: changing it needs the owner's approval.
 */
import { describe, expect, it } from 'vitest';
import { runSim, type SimOptions } from '../src/sim/harness';

const FAULTS = { delay: 0.3, drop: 0.1, duplicate: 0.1, reorder: 0.2, reconnect: 0.05 };

/**
 * The one refusal a healthy game can hear: a share sent again (after a reconnect, or because
 * the first answer was slow) when the server already has it. It changes nothing on screen.
 */
const EXPECTED = new Set(['ALREADY_REVEALED']);

const KINDS: { name: string; options: Omit<SimOptions, 'seed' | 'faults'> }[] = [
  { name: 'two players', options: { players: 2, steps: 60 } },
  { name: 'twelve players', options: { players: 12, steps: 160 } },
  { name: 'two people join after the start', options: { players: 4, steps: 80, lateJoiners: 2 } },
  { name: 'the server restarts in the middle of faulty traffic', options: { players: 4, steps: 80, restarts: 1 } },
  { name: 'long dropouts, then everyone reconnects at once', options: { players: 5, steps: 100, dropouts: { count: 3, steps: 25 }, reconnectAll: true } },
  { name: 'the facilitator drops out mid-game', options: { players: 4, steps: 80, facilitatorDropout: { steps: 30 } } },
];
const GAMES_PER_KIND = 5;
/** Seeds R4 doesn't use, so these are 30 more games rather than the same ones again. */
const FIRST_SEED = 10_001;

describe('N10: no simulated client hears an error its game kind does not expect', () => {
  // Shares of each size really happened in these games, not only in the code that picks them.
  const sizes = new Set<number>();
  let seed = FIRST_SEED;
  for (const kind of KINDS) {
    const from = seed;
    seed += GAMES_PER_KIND;
    it(`holds for ${GAMES_PER_KIND} games where ${kind.name} (seeds ${from} to ${from + GAMES_PER_KIND - 1})`, { timeout: 120_000 }, async () => {
      const unexpected: string[] = [];
      for (let s = from; s < from + GAMES_PER_KIND; s++) {
        const result = await runSim({ seed: s, faults: FAULTS, ...kind.options });
        for (const client of result.clients) {
          for (const error of client.errors) if (!EXPECTED.has(error.code)) unexpected.push(`seed ${s}, ${client.label}: ${error.code} (${error.message})`);
        }
        // Shares the server accepted during the game, by how many cards (the harness counts them;
        // the final state alone shows few, since players also stop sharing).
        for (const [size, count] of Object.entries(result.stats.sharesBySize)) if (count > 0) sizes.add(Number(size));
      }
      expect(unexpected).toEqual([]);
    });
  }

  it('players shared 1, 2 and 3 cards across these games', () => {
    expect([...sizes].sort()).toEqual([1, 2, 3]);
  });
});
