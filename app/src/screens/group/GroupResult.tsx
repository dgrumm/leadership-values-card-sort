import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';
import { useFocusOnMount } from '../../components/GameHeader';

/**
 * A group player's result: their final cards, in order, and the choice of whether the group
 * sees them. Nothing is shared unless they choose to (plan: reveal with a why). Private notes
 * stay on this device either way.
 */
export function GroupResult({ solo, group }: ScreenProps) {
  const { game, cards } = solo!;
  const titleRef = useFocusOnMount<HTMLHeadingElement>();
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 pt-6 pb-8">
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
      <section className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
        <h2 className="font-semibold text-ink">Share these with the group?</h2>
        <p className="text-ink-muted">Only your final cards, in this order. Your notes stay on this device. You can stop sharing at any time.</p>
        <Button onClick={group!.shareResult}>Share with the group</Button>
        <Button tone="quiet" onClick={group!.keepPrivate}>
          Keep it to myself
        </Button>
      </section>
    </main>
  );
}
