import type { Card } from '@values-cards/shared';

/** One value card face. Used by the sort screen and, small, on wall plaques. */
export function ValueCard({ card, size = 'large' }: { card: Card; size?: 'large' | 'small' }) {
  if (size === 'small') {
    return (
      <div className="rounded-card border border-line bg-surface-raised px-3 py-2">
        <p className="font-display text-lg leading-snug font-(--font-weight-display) text-ink">{card.value}</p>
      </div>
    );
  }
  return (
    <article className="flex aspect-[3/4] w-full flex-col justify-between rounded-card border border-line bg-surface-raised p-7 shadow-card">
      <p className="text-sm font-semibold tracking-widest text-ink-muted uppercase">Value</p>
      <div className="flex flex-col gap-4">
        <h2 className="font-display text-5xl leading-none break-words hyphens-auto font-(--font-weight-display) text-ink">{card.value}</h2>
        <p className="text-xl leading-relaxed text-ink-muted">{card.description}</p>
      </div>
      <p className="text-sm text-ink-muted">Does this matter most to you?</p>
    </article>
  );
}
