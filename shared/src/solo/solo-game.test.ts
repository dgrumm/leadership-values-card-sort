/** Slice 1: the solo game's rules, including one-tap undo (I5) and the blocked-action reasons (I4). */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RoundConfig } from '../schemas/config.js';
import {
  finishBlocker,
  parseSoloGame,
  reflectionPrompt,
  soloReduce,
  startSoloGame,
  trimBlocker,
  type SoloAction,
  type SoloGame,
} from './solo-game.js';

const CLASSIC: RoundConfig[] = [
  { name: 'Open triage', keep: 'any', rank: false },
  { name: 'Top 8', keep: 8, rank: false },
  { name: 'Top 3', keep: 3, rank: true },
];

const run = (game: SoloGame, ...actions: SoloAction[]) => actions.reduce(soloReduce, game);
const times = (n: number, a: SoloAction): SoloAction[] => Array.from({ length: n }, () => a);

describe('solo game', () => {
  it('starts on round 1 with the whole deck shuffled the same way for the same seed', () => {
    const a = startSoloGame(40, CLASSIC, 's');
    expect(a.step).toBe('sorting');
    expect(a.round).toBe(1);
    expect([...a.queue].sort((x, y) => x - y)).toEqual(Array.from({ length: 40 }, (_, i) => i));
    expect(startSoloGame(40, CLASSIC, 's').queue).toEqual(a.queue);
    expect(startSoloGame(40, CLASSIC, 't').queue).not.toEqual(a.queue);
  });

  it('keeps and lets go of the top card', () => {
    const g = startSoloGame(5, CLASSIC.slice(1), 's');
    const [first, second] = g.queue;
    const next = run(g, { type: 'keep' }, { type: 'cut' });
    expect(next.kept).toEqual([first]);
    expect(next.cut).toEqual([second]);
    expect(next.queue).toHaveLength(3);
  });

  it('undo puts the last card back on top, exactly as it was (I5)', () => {
    const g = startSoloGame(10, CLASSIC, 's');
    const after = run(g, { type: 'keep' }, { type: 'cut' });
    const undone = run(after, { type: 'undo' });
    expect(undone).toEqual(run(g, { type: 'keep' }));
    expect(run(undone, { type: 'undo' })).toEqual(g);
    expect(run(g, { type: 'undo' })).toBe(g); // nothing to undo: unchanged
  });

  it('undo works on the last card of a round, before the round is finished', () => {
    const g = run(startSoloGame(3, CLASSIC, 's'), ...times(3, { type: 'cut' }));
    expect(g.queue).toHaveLength(0);
    expect(finishBlocker(g)).toMatch(/Keep at least 1 card/);
    const back = run(g, { type: 'undo' });
    expect(back.queue).toHaveLength(1);
  });

  it('says how many cards are left instead of silently refusing to finish (I4)', () => {
    const g = startSoloGame(4, CLASSIC, 's');
    expect(finishBlocker(g)).toBe('Sort 4 more cards to finish this round');
    expect(run(g, { type: 'finishRound' })).toBe(g);
    expect(finishBlocker(run(g, ...times(3, { type: 'keep' })))).toBe('Sort 1 more card to finish this round');
  });

  it('round 1 (keep any) goes straight to reflection, and undo ends with the round', () => {
    const g = run(startSoloGame(12, CLASSIC, 's'), ...times(12, { type: 'keep' }), { type: 'finishRound' });
    expect(g.step).toBe('reflecting');
    expect(run(g, { type: 'undo' })).toBe(g);
  });

  it('keeping more than the round allows opens trim; Continue waits until it fits', () => {
    let g = run(startSoloGame(12, CLASSIC, 's'), ...times(12, { type: 'keep' }), { type: 'finishRound' }, { type: 'reflect', note: '' });
    expect(g.round).toBe(2);
    g = run(g, ...times(12, { type: 'keep' }), { type: 'finishRound' });
    expect(g.step).toBe('trimming');
    expect(trimBlocker(g)).toBe('Let go of 4 more to continue');
    expect(run(g, { type: 'finishTrim' })).toBe(g);
    const [a, b, c, d] = g.kept as [number, number, number, number];
    g = run(g, { type: 'trimCut', card: a }, { type: 'trimCut', card: b }, { type: 'trimCut', card: c });
    expect(trimBlocker(g)).toBe('Let go of 1 more to continue');
    g = run(g, { type: 'trimRestore', card: a }, { type: 'trimCut', card: a }, { type: 'trimCut', card: d });
    expect(trimBlocker(g)).toBeNull();
    g = run(g, { type: 'finishTrim' });
    expect(g.step).toBe('reflecting');
    expect(g.kept).toHaveLength(8);
    expect(g.cut).toEqual(expect.arrayContaining([a, b, c, d]));
  });

  it('keeping 8 or fewer in the Top 8 round skips trim', () => {
    let g = run(startSoloGame(12, CLASSIC, 's'), ...times(12, { type: 'keep' }), { type: 'finishRound' }, { type: 'reflect', note: '' });
    g = run(g, ...times(6, { type: 'keep' }), ...times(6, { type: 'cut' }), { type: 'finishRound' });
    expect(g.step).toBe('reflecting');
  });

  it('plays a whole classic game: 40 → 8 → 3, ranked, with private notes', () => {
    let g = startSoloGame(40, CLASSIC, 's');
    g = run(g, ...times(15, { type: 'keep' }), ...times(25, { type: 'cut' }), { type: 'finishRound' }, { type: 'reflect', note: '  Letting go of Family was hard  ' });
    g = run(g, ...times(8, { type: 'keep' }), ...times(7, { type: 'cut' }), { type: 'finishRound' }, { type: 'reflect', note: '' });
    g = run(g, ...times(3, { type: 'keep' }), ...times(5, { type: 'cut' }), { type: 'finishRound' });
    expect(g.step).toBe('reflecting');
    g = run(g, { type: 'reflect', note: 'Honesty first' });
    expect(g.step).toBe('ranking');
    const [x, y, z] = g.ranking as [number, number, number];
    g = run(g, { type: 'rankMove', from: 2, to: 0 });
    expect(g.ranking).toEqual([z, x, y]);
    g = run(g, { type: 'finishRank' });
    expect(g.step).toBe('done');
    expect(g.notes).toEqual({ '1': 'Letting go of Family was hard', '3': 'Honesty first' });
  });

  it('a saved game reads back the same, and a damaged one reads back as nothing', () => {
    const g = run(startSoloGame(40, CLASSIC, 's'), { type: 'keep' }, { type: 'cut' });
    expect(parseSoloGame(JSON.parse(JSON.stringify(g)), 40)).toEqual(g);
    expect(parseSoloGame(JSON.parse(JSON.stringify(g)), 72)).toBeNull();
    expect(parseSoloGame({ ...g, kept: [g.cut[0]] }, 40)).toBeNull();
    expect(parseSoloGame('nonsense', 40)).toBeNull();
    expect(parseSoloGame(null, 40)).toBeNull();
  });

  it('has a prompt for every round', () => {
    expect(reflectionPrompt(1)).toBe('Which card was hardest to let go?');
    expect(reflectionPrompt(9)).toBe(reflectionPrompt(3));
  });

  it('never loses or duplicates a card, whatever is pressed in whatever order (property)', () => {
    const action = fc.oneof(
      fc.constant<SoloAction>({ type: 'keep' }),
      fc.constant<SoloAction>({ type: 'cut' }),
      fc.constant<SoloAction>({ type: 'undo' }),
      fc.constant<SoloAction>({ type: 'finishRound' }),
      fc.constant<SoloAction>({ type: 'finishTrim' }),
      fc.constant<SoloAction>({ type: 'finishRank' }),
      fc.string({ maxLength: 5 }).map((note): SoloAction => ({ type: 'reflect', note })),
      fc.nat(40).map((card): SoloAction => ({ type: 'trimCut', card })),
      fc.nat(40).map((card): SoloAction => ({ type: 'trimRestore', card })),
      fc.tuple(fc.nat(10), fc.nat(10)).map(([from, to]): SoloAction => ({ type: 'rankMove', from, to })),
    );
    fc.assert(
      fc.property(fc.array(action, { maxLength: 300 }), (actions) => {
        let g = startSoloGame(40, CLASSIC, 'p');
        let roundStart = new Set(g.queue);
        let round = g.round;
        for (const a of actions) {
          g = soloReduce(g, a);
          if (g.round !== round) {
            roundStart = new Set(g.queue);
            round = g.round;
          }
          const inRound = g.step === 'ranking' || g.step === 'done' ? g.ranking : [...g.queue, ...g.kept, ...g.trimmed];
          expect(new Set(inRound).size).toBe(inRound.length);
          if (g.step !== 'ranking' && g.step !== 'done') {
            expect(new Set([...inRound, ...g.cut])).toEqual(roundStart);
          }
          expect(parseSoloGame(JSON.parse(JSON.stringify(g)), 40)).toEqual(g);
        }
      }),
      { numRuns: 300 },
    );
  });
});
