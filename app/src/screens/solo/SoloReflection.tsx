import { useState } from 'react';
import { currentRound, isLastRound, reflectionPrompt, NOTE_MAX } from '@values-cards/shared';
import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';
import { GameHeader, keptLabel } from '../../components/GameHeader';

/** A private moment after each round: one prompt, an optional note that stays on this device. */
export function SoloReflection({ solo }: ScreenProps) {
  const { game, act, leave } = solo!;
  const [note, setNote] = useState(game.notes[String(game.round)] ?? '');
  const last = isLastRound(game);
  const next = last ? (currentRound(game).rank ? `Put your ${game.kept.length} in order` : 'See your result') : `Start round ${game.round + 1}`;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 pt-6 pb-8">
      <GameHeader game={game} onLeave={leave} asHeading status={`Round ${game.round} done. ${keptLabel(game)}.`} />
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          act({ type: 'reflect', note });
        }}
      >
        <label className="flex flex-col gap-3">
          <span className="font-display text-3xl leading-tight text-ink">{reflectionPrompt(game.round)}</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={NOTE_MAX}
            rows={4}
            aria-describedby="note-hint"
            placeholder="A few words, if you like"
            className="rounded-control border border-line bg-surface-raised px-4 py-3 text-lg text-ink"
          />
        </label>
        <p id="note-hint" className="text-sm text-ink-muted">
          Optional. Only you see this, and it stays on this device.
        </p>
        <Button type="submit">{next}</Button>
      </form>
    </main>
  );
}
