/**
 * Product invariants under any sequence of intents (ported from v2 to the v3 protocol):
 * replays are no-ops, reveals are write-once, keep counts are enforced by the server,
 * no event carries a reveal that isn't current, and the version moves by exactly one per
 * versioned event (the basis of F8's gap detection).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyIntent, initialSession } from './apply-intent.js';
import type { Intent } from '../schemas/messages.js';
import type { SessionState } from '../schemas/session.js';

const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const P2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OUTSIDER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const deps = { newParticipantId: () => crypto.randomUUID(), now: () => 0 };

function start(): SessionState {
  const person = (name: string, role: 'facilitator' | 'participant') => ({ name, avatarHue: 1, role, connected: true, progress: { round: 1, sorted: 0, kept: 0, done: false } });
  return {
    ...initialSession('ABC234', {
      title: 'Prop test',
      deck: { name: 'Deck', source: 'bundled', cards: Array.from({ length: 5 }, (_, i) => ({ value: `Card${i}`, description: `Desc${i}` })) },
      rounds: [{ name: 'R1', keep: 2, rank: false }, { name: 'R2', keep: 1, rank: true }],
      theme: { variant: 'default' },
      facilitated: true,
    }),
    phase: 'active',
    participants: { [P1]: person('P1', 'facilitator'), [P2]: person('P2', 'participant') },
  };
}

const idArb = fc.constantFrom('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003');
const who = fc.constantFrom(P1, P2, OUTSIDER);
const round = fc.integer({ min: 1, max: 3 });
const intentArb: fc.Arbitrary<Intent> = fc.oneof(
  fc.record({ type: fc.constant('reveal' as const), intentId: idArb, participantId: who, round, snapshot: fc.record({ cards: fc.uniqueArray(fc.integer({ min: 0, max: 6 }), { maxLength: 3 }), ranked: fc.boolean(), revealedAt: fc.integer() }) }),
  fc.record({ type: fc.constant('unreveal' as const), intentId: idArb, participantId: who, round }),
  fc.record({ type: fc.constant('reportProgress' as const), intentId: idArb, participantId: who, round, sorted: fc.nat(), kept: fc.nat(), done: fc.boolean() }),
  fc.record({ type: fc.constant('openRound' as const), intentId: idArb, participantId: who, round }),
  fc.record({ type: fc.constant('setSpotlight' as const), intentId: idArb, participantId: who, target: fc.oneof(fc.constant(null), who) }),
  fc.record({ type: fc.constant('nudge' as const), intentId: idArb, participantId: who, text: fc.constant('hi') }),
  fc.record({ type: fc.constant('setTimer' as const), intentId: idArb, participantId: who, seconds: fc.oneof(fc.constant(null), fc.integer({ min: 1, max: 600 })) }),
  fc.record({ type: fc.constant('conclude' as const), intentId: idArb, participantId: who }),
);

describe('reducer invariants (property)', () => {
  it('holds for any sequence of intents', () => {
    fc.assert(
      fc.property(fc.array(intentArb, { minLength: 1, maxLength: 40 }), (intents) => {
        let state = start();
        const revealed = new Set<string>();
        const applied = new Set<string>();
        for (const intent of intents) {
          const before = state;
          const key = `${'participantId' in intent ? intent.participantId : ''}:${intent.intentId}`;
          const result = applyIntent(state, intent, deps);
          if ('rejection' in result) {
            continue;
          }
          if (applied.has(key)) {
            expect(result.state).toBe(before);
            expect(result.events).toEqual([]);
            continue;
          }
          applied.add(key);
          const versioned = result.events.filter((e) => e.type === 'state' || e.type === 'patch').length;
          expect(versioned).toBeLessThanOrEqual(1);
          expect(result.state.version).toBe(before.version + versioned);
          if (intent.type === 'reveal') {
            const k = `${intent.participantId}:${intent.round}`;
            expect(revealed.has(k)).toBe(false);
            const cfg = before.config.rounds[intent.round - 1]!;
            expect(intent.round).toBe(before.config.rounds.length);
            if (cfg.keep !== 'any') expect(intent.snapshot.cards.length).toBe(cfg.keep);
            revealed.add(k);
          }
          if (intent.type === 'unreveal') revealed.delete(`${intent.participantId}:${intent.round}`);
          for (const event of result.events) {
            if (event.type === 'patch' && event.patch.reveals) {
              for (const [pid, byRound] of Object.entries(event.patch.reveals)) {
                for (const r of Object.keys(byRound ?? {})) expect(revealed.has(`${pid}:${r}`)).toBe(true);
              }
            }
          }
          state = result.state;
        }
      }),
      { numRuns: 300 },
    );
  });
});
