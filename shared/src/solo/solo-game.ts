import { z } from 'zod';
import { RoundConfigSchema, type RoundConfig } from '../schemas/config.js';
import { shuffle } from '../engine/shuffle.js';

/**
 * Slice 1: one person sorting a deck on their own device. Pure state and transitions, no I/O.
 * Cards are deck indices (tenet 6), so a saved game never holds card text.
 *
 * The flow for each round: sort every card (keep or let go, with undo), finish the round,
 * trim if more were kept than the round allows, reflect privately, then the next round.
 * The last round ends with ranking when its config asks for it, then the result.
 */
export const SOLO_STEPS = ['sorting', 'trimming', 'reflecting', 'ranking', 'done'] as const;
export type SoloStep = (typeof SOLO_STEPS)[number];

const Move = z.object({ kind: z.enum(['keep', 'cut']), card: z.number().int().nonnegative() });
export type SoloMove = z.infer<typeof Move>;

export const SoloGameSchema = z.object({
  version: z.literal(1),
  seed: z.string().min(1),
  deckSize: z.number().int().positive(),
  rounds: z.array(RoundConfigSchema).min(1),
  round: z.number().int().positive(),
  step: z.enum(SOLO_STEPS),
  queue: z.array(z.number().int().nonnegative()),
  kept: z.array(z.number().int().nonnegative()),
  cut: z.array(z.number().int().nonnegative()),
  /** This round's moves, newest last. Undo pops from here (I5). Cleared when a round ends. */
  history: z.array(Move),
  /** Cards let go on the trim screen this round. */
  trimmed: z.array(z.number().int().nonnegative()),
  /** Private reflection notes by round number. They never leave the device. */
  notes: z.record(z.string(), z.string()),
  ranking: z.array(z.number().int().nonnegative()),
});
export type SoloGame = z.infer<typeof SoloGameSchema>;

export type SoloAction =
  | { type: 'keep' }
  | { type: 'cut' }
  | { type: 'undo' }
  | { type: 'finishRound' }
  | { type: 'trimCut'; card: number }
  | { type: 'trimRestore'; card: number }
  | { type: 'finishTrim' }
  | { type: 'reflect'; note: string }
  | { type: 'rankMove'; from: number; to: number }
  | { type: 'finishRank' };

/** The longest private note kept. */
export const NOTE_MAX = 1000;

export function startSoloGame(deckSize: number, rounds: readonly RoundConfig[], seed: string): SoloGame {
  const all = Array.from({ length: deckSize }, (_, i) => i);
  return {
    version: 1,
    seed,
    deckSize,
    rounds: [...rounds],
    round: 1,
    step: 'sorting',
    queue: shuffle(all, `${seed}:1`),
    kept: [],
    cut: [],
    history: [],
    trimmed: [],
    notes: {},
    ranking: [],
  };
}

export function currentRound(game: SoloGame): RoundConfig {
  return game.rounds[game.round - 1]!;
}

export function isLastRound(game: SoloGame): boolean {
  return game.round === game.rounds.length;
}

/** How many more must go before the player may move on, or 0. */
export function overBy(game: SoloGame): number {
  const { keep } = currentRound(game);
  return keep === 'any' ? 0 : Math.max(0, game.kept.length - keep);
}

/**
 * Why the player can't finish the round yet, in plain words, or null when they can (I4).
 * Only meaningful once the queue is empty.
 */
export function finishBlocker(game: SoloGame): string | null {
  if (game.queue.length > 0) {
    const n = game.queue.length;
    return `Sort ${n} more ${n === 1 ? 'card' : 'cards'} to finish this round`;
  }
  if (game.kept.length === 0) return 'Keep at least 1 card to continue. Tap Undo to bring one back';
  return null;
}

/** Why trimming can't finish yet, or null (I4). */
export function trimBlocker(game: SoloGame): string | null {
  const n = overBy(game);
  if (n > 0) return `Let go of ${n} more to continue`;
  if (game.kept.length === 0) return 'Bring back at least 1 card to continue';
  return null;
}

function afterRound(game: SoloGame): SoloGame {
  return { ...game, step: overBy(game) > 0 ? 'trimming' : 'reflecting' };
}

function nextRoundOrRank(game: SoloGame): SoloGame {
  if (isLastRound(game)) {
    return currentRound(game).rank ? { ...game, step: 'ranking', ranking: [...game.kept] } : { ...game, step: 'done', ranking: [...game.kept] };
  }
  const round = game.round + 1;
  return {
    ...game,
    round,
    step: 'sorting',
    queue: shuffle(game.kept, `${game.seed}:${round}`),
    kept: [],
    cut: [],
    history: [],
    trimmed: [],
  };
}

/** The solo game's one reducer. Actions that don't apply leave the game unchanged. */
export function soloReduce(game: SoloGame, action: SoloAction): SoloGame {
  switch (action.type) {
    case 'keep':
    case 'cut': {
      if (game.step !== 'sorting' || game.queue.length === 0) return game;
      const [card, ...queue] = game.queue as [number, ...number[]];
      const kind = action.type;
      return {
        ...game,
        queue,
        kept: kind === 'keep' ? [...game.kept, card] : game.kept,
        cut: kind === 'cut' ? [...game.cut, card] : game.cut,
        history: [...game.history, { kind, card }],
      };
    }
    case 'undo': {
      if (game.step !== 'sorting' || game.history.length === 0) return game;
      const last = game.history[game.history.length - 1]!;
      const without = (list: number[]) => list.filter((c) => c !== last.card);
      return {
        ...game,
        queue: [last.card, ...game.queue],
        kept: last.kind === 'keep' ? without(game.kept) : game.kept,
        cut: last.kind === 'cut' ? without(game.cut) : game.cut,
        history: game.history.slice(0, -1),
      };
    }
    case 'finishRound':
      if (game.step !== 'sorting' || finishBlocker(game) !== null) return game;
      return afterRound({ ...game, history: [] });
    case 'trimCut':
      if (game.step !== 'trimming' || !game.kept.includes(action.card)) return game;
      return { ...game, kept: game.kept.filter((c) => c !== action.card), trimmed: [...game.trimmed, action.card] };
    case 'trimRestore':
      if (game.step !== 'trimming' || !game.trimmed.includes(action.card)) return game;
      return { ...game, trimmed: game.trimmed.filter((c) => c !== action.card), kept: [...game.kept, action.card] };
    case 'finishTrim':
      if (game.step !== 'trimming' || trimBlocker(game) !== null) return game;
      return { ...game, step: 'reflecting', cut: [...game.cut, ...game.trimmed], trimmed: [] };
    case 'reflect': {
      if (game.step !== 'reflecting') return game;
      const note = action.note.trim().slice(0, NOTE_MAX);
      const notes = { ...game.notes };
      if (note) notes[String(game.round)] = note;
      else delete notes[String(game.round)];
      return nextRoundOrRank({ ...game, notes });
    }
    case 'rankMove': {
      if (game.step !== 'ranking') return game;
      const { from, to } = action;
      const n = game.ranking.length;
      if (from === to || from < 0 || to < 0 || from >= n || to >= n) return game;
      const ranking = [...game.ranking];
      const [moved] = ranking.splice(from, 1);
      ranking.splice(to, 0, moved!);
      return { ...game, ranking };
    }
    case 'finishRank':
      return game.step === 'ranking' ? { ...game, step: 'done' } : game;
  }
}

/** Reads a saved game back, or null when it is missing, damaged or from another deck size. */
export function parseSoloGame(raw: unknown, deckSize: number): SoloGame | null {
  const result = SoloGameSchema.safeParse(raw);
  if (!result.success || result.data.deckSize !== deckSize) return null;
  const g = result.data;
  if (g.round > g.rounds.length) return null;
  const inPlay = [...g.queue, ...g.kept, ...g.cut, ...g.trimmed];
  if (inPlay.some((c) => c >= deckSize) || new Set(inPlay).size !== inPlay.length) return null;
  return g;
}

/** Built-in private reflection prompts, one per round (plan: a set of 3 built in). */
export const REFLECTION_PROMPTS = [
  'Which card was hardest to let go?',
  'What do the cards you kept have in common?',
  'Which of these would you protect first if you had to choose?',
] as const;

export function reflectionPrompt(round: number): string {
  return REFLECTION_PROMPTS[Math.min(round, REFLECTION_PROMPTS.length) - 1]!;
}
