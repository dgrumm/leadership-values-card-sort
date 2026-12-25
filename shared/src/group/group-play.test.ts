import { describe, expect, it } from 'vitest';
import { displayNames, progressMatches, progressOf } from './group-play.js';
import { soloReduce, startSoloGame } from '../solo/solo-game.js';

const rounds = [
  { name: 'Open triage', keep: 'any' as const, rank: false },
  { name: 'Top 8', keep: 8, rank: false },
  { name: 'Top 3', keep: 3, rank: true },
];

describe('progressOf', () => {
  it('counts sorted against the round total, and undo takes one back', () => {
    let g = startSoloGame(40, rounds, 'seed');
    expect(progressOf(g)).toEqual({ round: 1, sorted: 0, kept: 0, total: 40, done: false });
    g = soloReduce(soloReduce(soloReduce(g, { type: 'keep' }), { type: 'cut' }), { type: 'keep' });
    expect(progressOf(g)).toMatchObject({ sorted: 3, kept: 2, total: 40 });
    g = soloReduce(g, { type: 'undo' });
    expect(progressOf(g)).toMatchObject({ sorted: 2, kept: 1 });
  });

  it('a finished round reads as all sorted, and the next round counts from its own total', () => {
    let g = startSoloGame(40, rounds, 'seed');
    for (let i = 0; i < 40; i++) g = soloReduce(g, { type: i < 8 ? 'keep' : 'cut' });
    g = soloReduce(g, { type: 'finishRound' });
    expect(progressOf(g)).toMatchObject({ round: 1, sorted: 40, total: 40 });
    g = soloReduce(g, { type: 'reflect', note: '' });
    expect(progressOf(g)).toEqual({ round: 2, sorted: 0, kept: 0, total: 8, done: false });
  });
});

describe('progressMatches', () => {
  it('compares every count', () => {
    const mine = { round: 1, sorted: 3, kept: 2, total: 40, done: false };
    expect(progressMatches({ ...mine, seq: 4 }, mine)).toBe(true);
    expect(progressMatches({ ...mine, sorted: 2 }, mine)).toBe(false);
    expect(progressMatches(undefined, mine)).toBe(false);
  });
});

describe('displayNames', () => {
  it('keeps the first of a name as is and numbers the rest in join order', () => {
    expect(displayNames({ a: { name: 'Sam' }, b: { name: 'Avery' }, c: { name: 'Sam' }, d: { name: 'Sam' } })).toEqual({ a: 'Sam', b: 'Avery', c: 'Sam (2)', d: 'Sam (3)' });
  });
});

import { applyIntent, initialSession } from '../engine/apply-intent.js';
import type { SessionState } from '../schemas/session.js';

describe('reportProgress ordering (R4)', () => {
  const P = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const base = (): SessionState => ({
    ...initialSession('ABC234', { title: 't', deck: { name: 'd', source: 'bundled', cards: [{ value: 'A', description: 'a' }] }, rounds, theme: { variant: 'default' }, facilitated: true }),
    phase: 'active',
    participants: { [P]: { name: 'P', avatarHue: 1, role: 'participant', connected: true, progress: { round: 1, sorted: 0, kept: 0, done: false } } },
  });
  const report = (seq: number, sorted: number) => ({ type: 'reportProgress' as const, intentId: crypto.randomUUID(), participantId: P, round: 1, sorted, kept: 0, done: false, total: 40, seq });

  it('applies a newer report and ignores one that arrives late', () => {
    const deps = { newParticipantId: () => P, now: () => 0 };
    const a = applyIntent(base(), report(2, 5), deps);
    if (!('state' in a)) throw new Error('rejected');
    expect(a.state.participants[P]!.progress).toMatchObject({ sorted: 5, seq: 2 });
    const late = applyIntent(a.state, report(1, 3), deps);
    if (!('state' in late)) throw new Error('rejected');
    expect(late.events).toEqual([]);
    expect(late.state.participants[P]!.progress.sorted).toBe(5);
    expect(late.state.version).toBe(a.state.version);
  });
});
