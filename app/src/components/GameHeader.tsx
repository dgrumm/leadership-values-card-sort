import { useEffect, useRef } from 'react';
import { currentRound, isLastRound, type SoloGame } from '@values-cards/shared';
import { Button } from './ui';

/** "Kept 5 of 8", or the open-ended version for a keep-any round (I3). */
export function keptLabel(game: SoloGame): string {
  const { keep } = currentRound(game);
  const next = isLastRound(game) ? undefined : game.rounds[game.round]!.keep;
  if (keep === 'any') return `Kept ${game.kept.length}, keep as many as you like${typeof next === 'number' ? `. Next round narrows to ${next}` : ''}`;
  const over = game.kept.length - keep;
  return over > 0 && game.step === 'sorting' ? `Kept ${game.kept.length} of ${keep}. You'll let go of ${over} at the end of this round` : `Kept ${game.kept.length} of ${keep}`;
}

/** Moves focus to a screen's main heading when the screen opens, so keyboard and screen-reader players start at the top. */
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

/**
 * Every solo screen opens with where the player is (I3): the round, its name, and the cards
 * kept against the target.
 */
export function GameHeader({ game, status, onLeave, asHeading = false }: { game: SoloGame; status?: string; onLeave(): void; asHeading?: boolean }) {
  const round = currentRound(game);
  const headingRef = useFocusOnMount<HTMLHeadingElement>();
  const label = (
    <>
      Round {game.round} of {game.rounds.length} <span className="font-normal text-ink-muted">· {round.name}</span>
    </>
  );
  return (
    <header className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        {asHeading ? (
          <h1 ref={headingRef} tabIndex={-1} className="font-semibold text-ink">
            {label}
          </h1>
        ) : (
          <p className="font-semibold text-ink">{label}</p>
        )}
        <Button tone="quiet" className="min-h-11 px-4 text-sm" onClick={onLeave}>
          Leave
        </Button>
      </div>
      <p className="text-sm text-ink-muted">{status ?? keptLabel(game)}</p>
    </header>
  );
}

/** A disabled control's reason, shown right beside it (I4). */
export function Reason({ id, children }: { id: string; children: string | null }) {
  if (!children) return null;
  return (
    <p id={id} className="text-center text-sm text-ink-muted">
      {children}
    </p>
  );
}
