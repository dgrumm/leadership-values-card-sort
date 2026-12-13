import { Plaque, type PlaqueProps } from './Plaque';

export interface WallViewProps {
  title: string;
  sharedCount: number;
  groupSize: number;
  plaques: PlaqueProps[];
}

/** The reveal wall: everyone who chose to share their final cards, with their summaries. */
export function WallView({ title, sharedCount, groupSize, plaques }: WallViewProps) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-8 px-10 py-10">
      <header className="flex items-end justify-between gap-6 border-b border-line pb-6">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold tracking-widest text-ink-muted uppercase">Final cards</p>
          <h1 className="font-display text-4xl font-(--font-weight-display) text-ink">{title}</h1>
        </div>
        <p className="text-lg text-ink-muted">
          {sharedCount} of {groupSize} have shared
        </p>
      </header>
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {plaques.map((p) => (
          <Plaque key={p.name} {...p} />
        ))}
      </section>
    </main>
  );
}
