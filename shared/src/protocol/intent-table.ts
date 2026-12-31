import type { IntentType } from '../schemas/messages.js';
import type { SessionPhase } from '../schemas/session.js';

/**
 * The intent-by-phase table from the plan (slice 0, F6), as data the reducer obeys.
 * Every cell is decided here; apply-intent.ts looks each intent up before doing anything
 * else, then applies the rules that sit inside an allowed cell (keep counts, own plaque…).
 */
export type RejectCode =
  | 'NOT_STARTED'
  | 'LOCKED'
  | 'STARTED'
  | 'CONCLUDED'
  | 'EXPIRED'
  | 'NO_REVEALS';

export type Cell =
  | { allow: 'anyone' }
  | { allow: 'own' }
  | { allow: 'facilitator' }
  | { allow: 'facilitatorOrOwnPlaque' }
  | { reject: RejectCode };

export const INTENT_ROWS = [
  'join',
  'rejoin',
  'updateConfig',
  'startGame',
  'reportProgress',
  'reveal',
  'unreveal',
  'nudge, setTimer',
  'openRound',
  'setSpotlight',
  'conclude',
] as const;
export type IntentRow = (typeof INTENT_ROWS)[number];

export function rowFor(type: IntentType): IntentRow {
  return type === 'nudge' || type === 'setTimer' ? 'nudge, setTimer' : type;
}

const anyone: Cell = { allow: 'anyone' };
const own: Cell = { allow: 'own' };
const facilitator: Cell = { allow: 'facilitator' };
const no = (reject: RejectCode): Cell => ({ reject });

export const INTENT_TABLE: Record<IntentRow, Record<SessionPhase, Cell>> = {
  join: { lobby: anyone, active: anyone, concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  rejoin: { lobby: own, active: own, concluded: own, expired: no('EXPIRED') },
  updateConfig: { lobby: facilitator, active: no('LOCKED'), concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  startGame: { lobby: facilitator, active: no('STARTED'), concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  reportProgress: { lobby: no('NOT_STARTED'), active: own, concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  reveal: { lobby: no('NOT_STARTED'), active: own, concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  unreveal: { lobby: no('NOT_STARTED'), active: own, concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  'nudge, setTimer': { lobby: facilitator, active: facilitator, concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  openRound: { lobby: no('NOT_STARTED'), active: facilitator, concluded: no('CONCLUDED'), expired: no('EXPIRED') },
  setSpotlight: {
    lobby: no('NO_REVEALS'),
    active: { allow: 'facilitatorOrOwnPlaque' },
    concluded: no('CONCLUDED'),
    expired: no('EXPIRED'),
  },
  conclude: { lobby: facilitator, active: facilitator, concluded: no('CONCLUDED'), expired: no('EXPIRED') },
};

/** Session phase statechart: the only moves a session can make. */
export const PHASE_TRANSITIONS: Record<SessionPhase, readonly SessionPhase[]> = {
  lobby: ['active', 'concluded', 'expired'],
  active: ['concluded', 'expired'],
  concluded: ['expired'],
  expired: [],
};

export function canMovePhase(from: SessionPhase, to: SessionPhase): boolean {
  return from === to || PHASE_TRANSITIONS[from].includes(to);
}
