import type { Card } from '@values-cards/shared';

export interface PlaqueProps {
  name: string;
  hue: number;
  cards: Card[];
  summary: string;
  spotlit?: boolean;
  /** The plaque's accessible name, e.g. "Blake's final cards". */
  label?: string;
}

/** A shared final result on the wall: the person, their cards in order, and the summary. */
export function Plaque({ name, hue, cards, summary, spotlit = false, label }: PlaqueProps) {
  return (
    <article aria-label={label} className={`flex flex-col gap-4 rounded-card border bg-surface p-6 shadow-card ${spotlit ? 'border-accent ring-2 ring-accent' : 'border-line'}`}>
      <header className="flex items-center gap-3">
        <span aria-hidden className="grid size-10 place-items-center rounded-full border-4 bg-highlight font-semibold text-ink" style={{ borderColor: `hsl(${hue} 60% 55%)` }}>
          {name.slice(0, 1)}
        </span>
        <h3 className="text-lg font-semibold text-ink">{name}</h3>
      </header>
      <ol className="flex flex-col gap-2">
        {cards.map((card, i) => (
          <li key={card.value} className="flex items-baseline gap-3">
            <span className="w-5 text-right text-sm font-semibold text-ink-muted">{i + 1}</span>
            <span className="font-display text-xl font-(--font-weight-display) text-ink">{card.value}</span>
          </li>
        ))}
      </ol>
      {summary ? <p className="border-t border-line pt-4 text-base leading-relaxed text-ink-muted">{summary}</p> : null}
    </article>
  );
}
