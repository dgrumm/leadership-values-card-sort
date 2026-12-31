import { useEffect, useRef } from 'react';
import { currentRound, trimBlocker } from '@values-cards/shared';
import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';
import { GameHeader, Reason, useFocusOnMount } from '../../components/GameHeader';

type ListName = 'Cards you kept' | 'Cards you let go';

/** Trim: more were kept than the round allows, so some have to go (S3). */
export function SoloTrim({ solo }: ScreenProps) {
  const { game, cards, act, leave } = solo!;
  const keep = currentRound(game).keep;
  const blocker = trimBlocker(game);
  const titleRef = useFocusOnMount<HTMLHeadingElement>();
  // After a row leaves one list, focus the row now in its place, or the heading (keyboard players keep their place).
  const pendingFocus = useRef<{ list: ListName; position: number } | null>(null);
  const focusNext = (list: ListName, position: number) => {
    pendingFocus.current = { list, position };
  };
  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    pendingFocus.current = null;
    const buttons = document.querySelectorAll<HTMLButtonElement>(`[aria-label="${pending.list}"] button`);
    (buttons[Math.min(pending.position, buttons.length - 1)] ?? titleRef.current)?.focus();
  }, [game.kept, game.trimmed, titleRef]);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 pt-6 pb-8">
      <GameHeader game={game} onLeave={leave} />
      <header className="flex flex-col gap-2">
        <h1 id="trim-title" ref={titleRef} tabIndex={-1} className="font-display text-4xl leading-tight text-ink">
          Narrow it down
        </h1>
        <p className="text-lg text-ink-muted">This round keeps {keep}. Let go of the ones that matter least right now.</p>
      </header>
      <ul aria-label="Cards you kept" className="flex flex-col gap-2">
        {game.kept.map((index, position) => {
          const card = cards[index]!;
          return (
            <li key={index} className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-2">
              <span className="font-semibold text-ink">{card.value}</span>
              <Button tone="quiet" className="min-h-11 px-4 text-sm" aria-label={`Let go of ${card.value}`} onClick={() => {
                  act({ type: 'trimCut', card: index });
                  focusNext('Cards you kept', position);
                }}>
                Let go
              </Button>
            </li>
          );
        })}
      </ul>
      {game.trimmed.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-ink-muted">Let go this round</h2>
          <ul aria-label="Cards you let go" className="flex flex-col gap-2">
            {game.trimmed.map((index, position) => {
              const card = cards[index]!;
              return (
                <li key={index} className="flex items-center justify-between gap-3 rounded-card border border-line px-4 py-2">
                  <span className="text-ink-muted line-through">{card.value}</span>
                  <Button tone="quiet" className="min-h-11 px-4 text-sm" aria-label={`Bring back ${card.value}`} onClick={() => {
                    act({ type: 'trimRestore', card: index });
                    focusNext('Cards you let go', position);
                  }}>
                    Bring back
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      <div className="flex flex-col gap-2">
        <Button disabled={blocker !== null} aria-describedby={blocker ? 'trim-reason' : undefined} onClick={() => act({ type: 'finishTrim' })}>
          Continue
        </Button>
        <Reason id="trim-reason">{blocker}</Reason>
      </div>
    </main>
  );
}
