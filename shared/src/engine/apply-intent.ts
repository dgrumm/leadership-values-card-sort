import type { Event, Intent } from '../schemas/messages.js';
import type { Participant, SessionPhase, SessionState } from '../schemas/session.js';
import { PROCESSED_INTENTS_CAP } from '../schemas/session.js';
import { DEFAULT_MAX_PLAYERS } from '../schemas/config.js';
import { INTENT_TABLE, canMovePhase, rowFor } from '../protocol/intent-table.js';

export interface Rejection {
  code: string;
  message: string;
}

export type ApplyIntentResult = { state: SessionState; events: Event[] } | { rejection: Rejection };

export interface ApplyIntentDeps {
  /** Overridable for deterministic tests; defaults to a real UUID. */
  newParticipantId: () => string;
  /** Injectable clock for timers and the simulation. */
  now: () => number;
}

const defaultDeps: ApplyIntentDeps = { newParticipantId: () => crypto.randomUUID(), now: () => Date.now() };

const MESSAGES: Record<string, string> = {
  NOT_STARTED: 'the game has not started yet',
  LOCKED: 'the game has started, so its setup is locked',
  STARTED: 'the game has already started',
  CONCLUDED: 'this session has concluded',
  EXPIRED: 'this session has expired',
  NO_REVEALS: 'nobody has shared yet',
  FORBIDDEN: 'only the facilitator can do that',
  FULL: 'this session is full',
};

function reject(code: string, message = MESSAGES[code] ?? code): ApplyIntentResult {
  return { rejection: { code, message } };
}

/** An accepted change: bump the version once, alongside the one versioned event. */
function changed(state: SessionState, versioned: Event, extra: Event[] = []): ApplyIntentResult {
  return { state: { ...state, version: state.version + 1 }, events: [versioned, ...extra] };
}

function recordProcessed(state: SessionState, participantId: string, intentId: string): SessionState {
  const existing = state.processedIntents[participantId] ?? [];
  return {
    ...state,
    processedIntents: { ...state.processedIntents, [participantId]: [...existing, intentId].slice(-PROCESSED_INTENTS_CAP) },
  };
}

function recordJoin(state: SessionState, intentId: string, participantId: string): SessionState {
  const entries = [...Object.entries(state.processedJoins), [intentId, participantId] as const].slice(-PROCESSED_INTENTS_CAP);
  return { ...state, processedJoins: Object.fromEntries(entries) };
}

function withPhase(state: SessionState, phase: SessionPhase): SessionState {
  if (!canMovePhase(state.phase, phase)) throw new Error(`illegal phase move ${state.phase} -> ${phase}`);
  return { ...state, phase };
}

/**
 * The session's one writer. Pure: same state + intent + deps gives the same result.
 * Order: replays are no-ops, then the intent-by-phase table decides, then the rules
 * inside an allowed cell.
 */
export function applyIntent(state: SessionState, intent: Intent, deps: ApplyIntentDeps = defaultDeps): ApplyIntentResult {
  if (intent.type === 'join' ? intent.intentId in state.processedJoins : (state.processedIntents[intent.participantId] ?? []).includes(intent.intentId)) {
    return { state, events: [] };
  }

  const cell = INTENT_TABLE[rowFor(intent.type)][state.phase];
  if ('reject' in cell) return reject(cell.reject);

  let actor: Participant | undefined;
  if (intent.type !== 'join') {
    actor = state.participants[intent.participantId];
    if (!actor) return reject('UNKNOWN_PARTICIPANT', 'no participant with that id');
    if (cell.allow === 'facilitator' && actor.role !== 'facilitator') return reject('FORBIDDEN');
  }

  switch (intent.type) {
    case 'join': {
      // The host can always come in; everyone else counts against the game's cap (N8). Someone
      // already in comes back with rejoin, which the cap never touches.
      if (intent.isCreator !== true) {
        const players = Object.values(state.participants).filter((p) => p.role !== 'facilitator').length;
        if (players >= (state.config.maxPlayers ?? DEFAULT_MAX_PLAYERS)) return reject('FULL');
      }
      const participantId = deps.newParticipantId();
      const startRound = state.config.facilitated ? state.openRound : 1;
      const participant: Participant = {
        name: intent.name,
        avatarHue: hueFromId(participantId),
        role: intent.isCreator === true ? 'facilitator' : 'participant',
        connected: true,
        progress: { round: state.phase === 'active' ? startRound : 1, sorted: 0, kept: 0, done: false },
      };
      const next = recordJoin({ ...state, participants: { ...state.participants, [participantId]: participant } }, intent.intentId, participantId);
      return changed(next, { type: 'patch', patch: { participants: { [participantId]: participant } } });
    }

    case 'rejoin': {
      const updated = { ...actor!, connected: true };
      const next = recordProcessed({ ...state, participants: { ...state.participants, [intent.participantId]: updated } }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { participants: { [intent.participantId]: updated } } });
    }

    case 'updateConfig': {
      const next = recordProcessed({ ...state, config: intent.config }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { config: intent.config } });
    }

    case 'startGame': {
      const next = recordProcessed(withPhase(state, 'active'), intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { phase: 'active' } });
    }

    case 'reportProgress': {
      // Reports can arrive late or twice; one older than the last applied changes nothing.
      const last = actor!.progress.seq;
      if (intent.seq !== undefined && last !== undefined && intent.seq <= last) {
        return { state: recordProcessed(state, intent.participantId, intent.intentId), events: [] };
      }
      const progress = {
        round: intent.round,
        sorted: intent.sorted,
        kept: intent.kept,
        done: intent.done,
        ...(intent.total !== undefined ? { total: intent.total } : {}),
        ...(intent.seq !== undefined ? { seq: intent.seq } : {}),
      };
      const updated = { ...actor!, progress };
      const next = recordProcessed({ ...state, participants: { ...state.participants, [intent.participantId]: updated } }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { participants: { [intent.participantId]: updated } } });
    }

    case 'reveal': {
      const { rounds, deck } = state.config;
      if (intent.round !== rounds.length) return reject('FINAL_ROUND_ONLY', 'only the final round can be shared');
      const roundCfg = rounds[intent.round - 1]!;
      const mine = state.reveals[intent.participantId] ?? {};
      if (mine[intent.round]) return reject('ALREADY_REVEALED', 'already shared (write-once; un-share first)');
      const cards = intent.snapshot.cards;
      // The keep count is a most, not an exact number: a player may finish the last round with
      // fewer (the sort allows it, and David shared 1 and 2 cards in his Dec 31 test).
      if (roundCfg.keep !== 'any' && cards.length > roundCfg.keep) {
        return reject('KEEP_COUNT_MISMATCH', `at most ${roundCfg.keep} cards can be shared, got ${cards.length}`);
      }
      if (cards.length === 0 || cards.some((i) => i >= deck.cards.length) || new Set(cards).size !== cards.length) {
        return reject('UNKNOWN_CARD', "shared cards must be distinct cards from this game's deck");
      }
      if (intent.snapshot.ranked !== roundCfg.rank) return reject('RANK_MISMATCH', `this round's ranked flag must be ${roundCfg.rank}`);
      const reveals = { ...state.reveals, [intent.participantId]: { ...mine, [intent.round]: intent.snapshot } };
      const next = recordProcessed({ ...state, reveals }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { reveals: { [intent.participantId]: reveals[intent.participantId]! } } });
    }

    case 'unreveal': {
      const rest = { ...(state.reveals[intent.participantId] ?? {}) };
      delete rest[intent.round];
      const spotlight = state.spotlight === intent.participantId && Object.keys(rest).length === 0 ? null : state.spotlight;
      const next = recordProcessed({ ...state, spotlight, reveals: { ...state.reveals, [intent.participantId]: rest } }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { reveals: { [intent.participantId]: rest }, spotlight } });
    }

    case 'nudge': {
      // Transient: no shared state changes, so no version bump.
      return { state: recordProcessed(state, intent.participantId, intent.intentId), events: [{ type: 'nudge', text: intent.text }] };
    }

    case 'setTimer': {
      const timer = intent.seconds === null ? null : { endsAt: deps.now() + intent.seconds * 1000 };
      const next = recordProcessed({ ...state, timer }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { timer } });
    }

    case 'openRound': {
      if (!state.config.facilitated) return reject('PEER_GAME', 'rounds open on their own in peer games');
      if (intent.round <= state.openRound || intent.round > state.config.rounds.length) {
        return reject('INVALID_ROUND', 'that round is already open or does not exist');
      }
      const next = recordProcessed({ ...state, openRound: intent.round }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { openRound: intent.round } });
    }

    case 'setSpotlight': {
      const target = intent.target;
      const isFacilitator = actor!.role === 'facilitator';
      const ownPlaque = target === intent.participantId || (target === null && state.spotlight === intent.participantId);
      if (!isFacilitator && !ownPlaque) return reject('FORBIDDEN', 'you can only spotlight your own plaque');
      if (target !== null && Object.keys(state.reveals[target] ?? {}).length === 0) return reject('NO_REVEALS', 'that person has not shared');
      const next = recordProcessed({ ...state, spotlight: target }, intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { spotlight: target } });
    }

    case 'conclude': {
      const next = recordProcessed(withPhase(state, 'concluded'), intent.participantId, intent.intentId);
      return changed(next, { type: 'patch', patch: { phase: 'concluded' } });
    }
  }
}

/** What's left of a session once its 24 hours are up: the code and the phase, nothing personal. */
export function expire(state: SessionState): SessionState {
  return { ...withPhase(state, 'expired'), version: state.version + 1, participants: {}, reveals: {}, spotlight: null, timer: null, processedIntents: {}, processedJoins: {} };
}

export function initialSession(code: string, config: SessionState['config']): SessionState {
  return { code, version: 0, config, phase: 'lobby', participants: {}, reveals: {}, spotlight: null, openRound: 1, timer: null, processedIntents: {}, processedJoins: {} };
}

/** Deterministic 0-359 hue from a UUID: a label-safe avatar colour, not identity. */
function hueFromId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash % 360;
}
