/**
 * F6 (slice 0, locked): every cell of the intent-by-phase table is in code, including that
 * opening a round is refused in peer games. One generated test per cell: 11 rows x 4 phases.
 *
 * EXPECTED is copied word for word from the plan Doc's "Intents by session phase" table.
 * It is deliberately independent of INTENT_TABLE: each test drives the real reducer.
 */
import { describe, expect, it } from 'vitest';
import { applyIntent, expire, initialSession } from '../engine/apply-intent.js';
import type { GameConfig } from '../schemas/config.js';
import type { Intent } from '../schemas/messages.js';
import type { SessionPhase, SessionState } from '../schemas/session.js';
import { INTENT_ROWS, type IntentRow } from './intent-table.js';

const EXPECTED: Record<IntentRow, [string, string, string, string]> = {
  join: ['ok', 'ok, late joiner starts at the open round', 'rejected: concluded', 'rejected: expired'],
  rejoin: ['ok', 'ok', 'ok, read-only', 'rejected: expired'],
  updateConfig: ['facilitator only', 'rejected: locked', 'rejected: concluded', 'rejected: expired'],
  startGame: ['facilitator only', 'rejected: started', 'rejected: concluded', 'rejected: expired'],
  reportProgress: ['rejected: not started', 'ok, own only', 'rejected: concluded', 'rejected: expired'],
  reveal: ['rejected: not started', 'ok, own, final round only, up to the keep count', 'rejected: concluded', 'rejected: expired'],
  unreveal: ['rejected: not started', 'ok, own only', 'rejected: concluded', 'rejected: expired'],
  'nudge, setTimer': ['facilitator only', 'facilitator only', 'rejected: concluded', 'rejected: expired'],
  openRound: ['rejected: not started', 'facilitator only', 'rejected: concluded', 'rejected: expired'],
  setSpotlight: ['rejected: no reveals', 'facilitator, or own plaque', 'rejected: concluded', 'rejected: expired'],
  conclude: ['facilitator only', 'facilitator only', 'rejected: concluded', 'rejected: expired'],
};
const PHASES: SessionPhase[] = ['lobby', 'active', 'concluded', 'expired'];

const F = '11111111-1111-4111-8111-111111111111'; // facilitator
const P = '22222222-2222-4222-8222-222222222222'; // participant who has shared
const Q = '33333333-3333-4333-8333-333333333333'; // participant who has not
const NEW = '44444444-4444-4444-8444-444444444444';

function config(facilitated: boolean): GameConfig {
  return {
    title: 'Table test',
    deck: { name: 'Five', source: 'bundled', cards: ['A', 'B', 'C', 'D', 'E'].map((v) => ({ value: v, description: `${v} card` })) },
    rounds: [
      { name: 'Triage', keep: 'any', rank: false },
      { name: 'Top 3', keep: 3, rank: false },
      { name: 'Top 2', keep: 2, rank: true },
    ],
    theme: { variant: 'default' },
    facilitated,
  };
}

function person(name: string, role: 'facilitator' | 'participant') {
  return { name, avatarHue: 1, role, connected: true, progress: { round: 1, sorted: 0, kept: 0, done: false } };
}

function stateIn(phase: SessionPhase, facilitated = true): SessionState {
  const base: SessionState = {
    ...initialSession('ABC234', config(facilitated)),
    participants: { [F]: person('Fay', 'facilitator'), [P]: person('Pat', 'participant'), [Q]: person('Quinn', 'participant') },
  };
  if (phase === 'lobby') return base;
  const active: SessionState = { ...base, phase: 'active', openRound: 2, reveals: { [P]: { 3: { cards: [0, 1], ranked: true, revealedAt: 1 } } } };
  if (phase === 'active') return active;
  const concluded: SessionState = { ...active, phase: 'concluded' };
  if (phase === 'concluded') return concluded;
  return expire(concluded);
}

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const deps = { newParticipantId: () => NEW, now: () => 1_000 };

/** A well-formed intent for each row, sent by `who`, so only the table decides. */
function intentFor(row: IntentRow, who: string, phase: SessionPhase): Intent[] {
  const intentId = id();
  const by = { intentId, participantId: who };
  switch (row) {
    case 'join': return [{ type: 'join', intentId, name: 'Newcomer' }];
    case 'rejoin': return [{ type: 'rejoin', ...by }];
    case 'updateConfig': return [{ type: 'updateConfig', ...by, config: config(true) }];
    case 'startGame': return [{ type: 'startGame', ...by }];
    case 'reportProgress': return [{ type: 'reportProgress', ...by, round: 2, sorted: 3, kept: 2, done: false }];
    case 'reveal': return [{ type: 'reveal', ...by, round: 3, snapshot: { cards: [2, 4], ranked: true, revealedAt: 5 } }];
    case 'unreveal': return [{ type: 'unreveal', ...by, round: 3 }];
    case 'nudge, setTimer': return [{ type: 'nudge', ...by, text: 'Two minutes left' }, { type: 'setTimer', intentId: id(), participantId: who, seconds: 120 }];
    case 'openRound': return [{ type: 'openRound', ...by, round: 3 }];
    case 'setSpotlight': return [{ type: 'setSpotlight', ...by, target: phase === 'lobby' ? who : P }];
    case 'conclude': return [{ type: 'conclude', ...by }];
  }
}

function run(state: SessionState, intent: Intent) {
  return applyIntent(state, intent, deps);
}
function accepted(state: SessionState, intent: Intent) {
  const result = run(state, intent);
  expect(result, JSON.stringify('rejection' in result ? result.rejection : '')).not.toHaveProperty('rejection');
  return result as Extract<ReturnType<typeof run>, { state: SessionState }>;
}
function rejectedWith(state: SessionState, intent: Intent, code: string) {
  const result = run(state, intent);
  expect(result).toHaveProperty('rejection.code', code);
}

describe('intent by phase table (F6): 11 rows x 4 phases', () => {
  it('covers exactly the plan table: 11 rows, 44 cells', () => {
    expect(Object.keys(EXPECTED)).toEqual([...INTENT_ROWS]);
    expect(INTENT_ROWS.length * PHASES.length).toBe(44);
  });

  for (const row of INTENT_ROWS) {
    PHASES.forEach((phase, column) => {
      const cell = EXPECTED[row][column]!;
      it(`${row} in ${phase}: ${cell}`, () => {
        const state = stateIn(phase);
        if (cell.startsWith('rejected: ')) {
          const code = cell.slice('rejected: '.length).toUpperCase().replace(/ /g, '_');
          // Rejected for everyone, the facilitator included.
          for (const who of [F, P]) for (const intent of intentFor(row, who, phase)) rejectedWith(state, intent, code);
          return;
        }
        switch (cell) {
          case 'ok':
          case 'ok, own only':
          case 'ok, read-only':
            for (const intent of intentFor(row, row === 'rejoin' ? P : Q, phase)) accepted(state, intent);
            if (cell === 'ok, read-only') expect(accepted(state, intentFor(row, P, phase)[0]!).state.phase).toBe('concluded');
            if (row === 'reportProgress') expect(accepted(state, intentFor(row, Q, phase)[0]!).state.participants[P]!.progress.round).toBe(1);
            return;
          case 'ok, late joiner starts at the open round': {
            const next = accepted(state, intentFor(row, '', phase)[0]!).state;
            expect(next.participants[NEW]!.progress.round).toBe(state.openRound);
            expect(state.openRound).toBe(2);
            return;
          }
          case 'facilitator only':
            for (const intent of intentFor(row, P, phase)) rejectedWith(state, intent, 'FORBIDDEN');
            for (const intent of intentFor(row, F, phase)) accepted(state, intent);
            return;
          case 'ok, own, final round only, up to the keep count': {
            accepted(state, intentFor(row, Q, phase)[0]!);
            // Fewer than the keep count is fine: a player can finish the last round with 1 card.
            accepted(state, { type: 'reveal', intentId: id(), participantId: Q, round: 3, snapshot: { cards: [4], ranked: true, revealedAt: 5 } });
            rejectedWith(state, { type: 'reveal', intentId: id(), participantId: Q, round: 2, snapshot: { cards: [1, 2, 3], ranked: false, revealedAt: 5 } }, 'FINAL_ROUND_ONLY');
            rejectedWith(state, { type: 'reveal', intentId: id(), participantId: Q, round: 3, snapshot: { cards: [1, 2, 3], ranked: true, revealedAt: 5 } }, 'KEEP_COUNT_MISMATCH');
            return;
          }
          case 'facilitator, or own plaque':
            accepted(state, { type: 'setSpotlight', intentId: id(), participantId: P, target: P });
            accepted(state, { type: 'setSpotlight', intentId: id(), participantId: F, target: P });
            rejectedWith(state, { type: 'setSpotlight', intentId: id(), participantId: Q, target: P }, 'FORBIDDEN');
            return;
          default:
            throw new Error(`no test for cell "${cell}"`);
        }
      });
    });
  }

  it('refuses opening a round in a peer game, even for the person who created it', () => {
    const peer = stateIn('active', false);
    rejectedWith(peer, { type: 'openRound', intentId: id(), participantId: F, round: 3 }, 'PEER_GAME');
  });

  it('treats a replayed intent as a no-op in every phase it was accepted in', () => {
    const state = stateIn('active');
    const intent: Intent = { type: 'reportProgress', intentId: id(), participantId: Q, round: 2, sorted: 1, kept: 1, done: false };
    const once = accepted(state, intent).state;
    const twice = accepted(once, intent);
    expect(twice.state).toBe(once);
    expect(twice.events).toEqual([]);
  });
});
