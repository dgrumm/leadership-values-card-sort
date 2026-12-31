/** F7 (slice 0, locked): each player screen comes from one player state. */
import { describe, expect, it } from 'vitest';
import { SCREENS, initialPlayer, playerTransition, screenFor, type PlayerState, type SortStep } from './player-flow.js';

const STEPS: SortStep[] = ['sorting', 'reflecting', 'trimming', 'ranking', 'done', 'onWall'];

/** Every shape a PlayerState can take. */
const ALL_STATES: PlayerState[] = [
  { kind: 'landing' },
  { kind: 'landing', notice: 'expired' },
  { kind: 'landing', notice: 'notFound' },
  { kind: 'naming', code: null },
  { kind: 'naming', code: 'ABC234' },
  ...(['lobby', 'active', 'concluded'] as const).flatMap((phase) => STEPS.map((step): PlayerState => ({ kind: 'inSession', code: 'ABC234', phase, step }))),
];

describe('player flow (F7)', () => {
  it('maps every player state to exactly one known screen, the same one every time', () => {
    for (const state of ALL_STATES) {
      const screen = screenFor(state);
      expect(SCREENS).toContain(screen);
      expect(screenFor(structuredClone(state))).toBe(screen);
    }
  });

  it('reaches every one of the nine screens', () => {
    expect(new Set(ALL_STATES.map(screenFor))).toEqual(new Set(SCREENS));
    expect(SCREENS).toEqual(['landing', 'join', 'lobby', 'round', 'reflection', 'trim', 'rank', 'result', 'wall']);
  });

  it('a host who creates a session lands in the lobby, never anywhere else', () => {
    let s = playerTransition(initialPlayer, { type: 'createChosen' });
    expect(screenFor(s)).toBe('join');
    s = playerTransition(s, { type: 'joined', code: 'ABC234', phase: 'lobby' });
    expect(screenFor(s)).toBe('lobby');
  });

  it('a guest who enters a code names themselves, then joins whatever phase the session is in', () => {
    const naming = playerTransition(initialPlayer, { type: 'codeEntered', code: 'ABC234' });
    expect(naming).toEqual({ kind: 'naming', code: 'ABC234' });
    expect(screenFor(playerTransition(naming, { type: 'joined', code: 'ABC234', phase: 'active' }))).toBe('round');
    expect(screenFor(playerTransition(naming, { type: 'joined', code: 'ABC234', phase: 'concluded' }))).toBe('wall');
    expect(screenFor(playerTransition(naming, { type: 'joined', code: 'ABC234', phase: 'expired' }))).toBe('landing');
  });

  it('follows the session phase: start, steps, conclude, expire', () => {
    let s = playerTransition(initialPlayer, { type: 'joined', code: 'ABC234', phase: 'lobby' });
    s = playerTransition(s, { type: 'stepChanged', step: 'trimming' });
    expect(screenFor(s)).toBe('lobby'); // steps only matter once the game is active
    s = playerTransition(s, { type: 'phaseChanged', phase: 'active' });
    for (const [step, screen] of [['sorting', 'round'], ['reflecting', 'reflection'], ['trimming', 'trim'], ['ranking', 'rank'], ['done', 'result'], ['onWall', 'wall']] as const) {
      s = playerTransition(s, { type: 'stepChanged', step });
      expect(screenFor(s)).toBe(screen);
    }
    s = playerTransition(s, { type: 'phaseChanged', phase: 'concluded' });
    expect(screenFor(s)).toBe('wall');
    expect(screenFor(playerTransition(s, { type: 'phaseChanged', phase: 'expired' }))).toBe('landing');
  });
});

describe('solo play (slice 1)', () => {
  const STEPS = [['sorting', 'round'], ['trimming', 'trim'], ['reflecting', 'reflection'], ['ranking', 'rank'], ['done', 'result']] as const;

  it('starts from the landing page and maps each solo step to exactly one screen', () => {
    let s = playerTransition(initialPlayer, { type: 'soloStep', step: 'sorting' });
    expect(screenFor(s)).toBe('round');
    for (const [step, screen] of STEPS) {
      s = playerTransition(s, { type: 'soloStep', step });
      expect(screenFor(s)).toBe(screen);
      expect(SCREENS).toContain(screen);
    }
    expect(screenFor(playerTransition(s, { type: 'left' }))).toBe('landing');
  });

  it('a solo step never pulls someone out of a group session or the naming step', () => {
    const naming = playerTransition(initialPlayer, { type: 'createChosen' });
    expect(playerTransition(naming, { type: 'soloStep', step: 'sorting' })).toBe(naming);
    const inSession = playerTransition(initialPlayer, { type: 'joined', code: 'ABC234', phase: 'lobby' });
    expect(playerTransition(inSession, { type: 'soloStep', step: 'sorting' })).toBe(inSession);
  });
});
