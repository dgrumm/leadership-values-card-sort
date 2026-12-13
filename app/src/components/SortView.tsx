import type { Card } from '@values-cards/shared';
import { Button } from './ui';
import { ValueCard } from './ValueCard';

export interface SortViewProps {
  roundLabel: string;
  position: number;
  total: number;
  kept: number;
  card: Card;
}

/** The sorting screen: one card at a time, keep it or let it go. */
export function SortView({ roundLabel, position, total, kept, card }: SortViewProps) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-5 pt-6 pb-8">
      <header className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-semibold text-ink">{roundLabel}</span>
          <span className="text-ink-muted">
            {position} of {total}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-highlight" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={position} aria-label="Cards sorted">
          <div className="h-full rounded-full bg-accent" style={{ width: `${(position / total) * 100}%` }} />
        </div>
      </header>
      <ValueCard card={card} />
      <div className="grid grid-cols-2 gap-3">
        <Button tone="quiet">Let go</Button>
        <Button tone="keep">Keep</Button>
      </div>
      <p className="text-center text-sm text-ink-muted">Kept so far: {kept}. Swipe, tap, or use the arrow keys.</p>
    </main>
  );
}
