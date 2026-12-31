import { useState } from 'react';
import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';
import { useFocusOnMount } from '../../components/GameHeader';

/** The result: your final cards, in order, and your private notes. All of it stays on this device. */
export function SoloResult({ solo }: ScreenProps) {
  const { game, cards, leave, startOver } = solo!;
  const [confirming, setConfirming] = useState(false);
  const titleRef = useFocusOnMount<HTMLHeadingElement>();
  const notes = Object.entries(game.notes).sort(([a], [b]) => Number(a) - Number(b));
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 pt-6 pb-8">
      <header className="flex flex-col gap-2">
        <p className="font-semibold text-ink">
          All {game.rounds.length} rounds done <span className="font-normal text-ink-muted">· Kept {game.ranking.length}</span>
        </p>
        <h1 ref={titleRef} tabIndex={-1} className="font-display text-4xl leading-tight text-ink">
          Your top {game.ranking.length}
        </h1>
      </header>
      <ol aria-label="Your values, in order" className="flex flex-col gap-3">
        {game.ranking.map((index, position) => {
          const card = cards[index]!;
          return (
            <li key={index} className="flex gap-4 rounded-card border border-line bg-surface-raised p-5">
              <span aria-hidden="true" className="font-display text-3xl text-accent">
                {position + 1}
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-display text-2xl text-ink">{card.value}</span>
                <span className="text-ink-muted">{card.description}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {notes.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-ink-muted">Your private notes</h2>
          <ul className="flex flex-col gap-2">
            {notes.map(([round, note]) => (
              <li key={round} className="rounded-card border border-line p-4 text-ink">
                <span className="text-sm text-ink-muted">Round {round}: </span>
                {note}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {confirming ? (
        <div role="group" aria-label="Start over?" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
          <p className="text-ink">Starting over clears this result from this device.</p>
          <Button onClick={startOver}>Yes, start over</Button>
          <Button tone="quiet" onClick={() => setConfirming(false)}>
            Keep my result
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Button tone="quiet" onClick={() => setConfirming(true)}>
            Start a new sort
          </Button>
          <Button tone="quiet" onClick={leave}>
            Back to start
          </Button>
        </div>
      )}
    </main>
  );
}
