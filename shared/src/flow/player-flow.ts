import type { SessionPhase } from '../schemas/session.js';
import type { SoloStep } from '../solo/solo-game.js';

/**
 * F7: the player's whole journey as one state. Every screen is a function of this state
 * alone (screenFor), so no screen ever reads a separate saved flag to decide where it is.
 * The bug this prevents: v2's facilitator, coming from the Create page, landed in the local
 * demo because a stored flag disagreed with the session.
 */
export const SCREENS = ['landing', 'join', 'lobby', 'round', 'reflection', 'trim', 'rank', 'result', 'wall'] as const;
export type Screen = (typeof SCREENS)[number];

/** Where a player is inside an active game. Local only: none of this leaves the device. */
export type SortStep = 'sorting' | 'reflecting' | 'trimming' | 'ranking' | 'done' | 'onWall';

export type PlayerState =
  | { kind: 'landing'; notice?: 'expired' | 'notFound' }
  /** Naming yourself: `code` null means you are creating a new session. */
  | { kind: 'naming'; code: string | null }
  | { kind: 'inSession'; code: string; phase: Exclude<SessionPhase, 'expired'>; step: SortStep }
  /** Sorting alone on this device (slice 1). The step always mirrors the solo game's own step. */
  | { kind: 'solo'; step: SoloStep };

export type PlayerEvent =
  | { type: 'createChosen' }
  | { type: 'codeEntered'; code: string }
  | { type: 'joined'; code: string; phase: SessionPhase }
  | { type: 'phaseChanged'; phase: SessionPhase }
  | { type: 'stepChanged'; step: SortStep }
  | { type: 'sessionMissing' }
  /** Starting or resuming a solo game, and every change of its step. */
  | { type: 'soloStep'; step: SoloStep }
  | { type: 'left' };

export const initialPlayer: PlayerState = { kind: 'landing' };

/** The player statechart. Events that don't apply in a state leave it unchanged. */
export function playerTransition(state: PlayerState, event: PlayerEvent): PlayerState {
  switch (event.type) {
    case 'soloStep':
      return state.kind === 'landing' || state.kind === 'solo' ? { kind: 'solo', step: event.step } : state;
    case 'createChosen':
      return state.kind === 'landing' ? { kind: 'naming', code: null } : state;
    case 'codeEntered':
      return state.kind === 'landing' ? { kind: 'naming', code: event.code } : state;
    case 'joined':
      if (event.phase === 'expired') return { kind: 'landing', notice: 'expired' };
      return { kind: 'inSession', code: event.code, phase: event.phase, step: 'sorting' };
    case 'phaseChanged':
      if (state.kind !== 'inSession') return state;
      if (event.phase === 'expired') return { kind: 'landing', notice: 'expired' };
      return { ...state, phase: event.phase };
    case 'stepChanged':
      return state.kind === 'inSession' && state.phase === 'active' ? { ...state, step: event.step } : state;
    case 'sessionMissing':
      return { kind: 'landing', notice: 'notFound' };
    case 'left':
      return { kind: 'landing' };
  }
}

const SOLO_SCREEN: Record<SoloStep, Screen> = {
  sorting: 'round',
  trimming: 'trim',
  reflecting: 'reflection',
  ranking: 'rank',
  done: 'result',
};

const STEP_SCREEN: Record<SortStep, Screen> = {
  sorting: 'round',
  reflecting: 'reflection',
  trimming: 'trim',
  ranking: 'rank',
  done: 'result',
  onWall: 'wall',
};

/** The one place a screen is chosen. */
export function screenFor(state: PlayerState): Screen {
  switch (state.kind) {
    case 'landing':
      return 'landing';
    case 'naming':
      return 'join';
    case 'solo':
      return SOLO_SCREEN[state.step];
    case 'inSession':
      if (state.phase === 'lobby') return 'lobby';
      if (state.phase === 'concluded') return 'wall';
      return STEP_SCREEN[state.step];
  }
}
