import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../theme/tokens.css';
import { applyStyle, cssVariables, STYLE_NAMES, STYLES, type StyleName } from '../theme/styles';
import { SortView } from '../components/SortView';
import { WallView } from '../components/WallView';
import { SORT_SAMPLE, WALL_SAMPLE } from './data';

/**
 * Slice 0 look samples (F1). The same two screens in each style; only the theme differs.
 * samples.html?style=<name>&screen=sort|wall shows one screen; with no query it lists them.
 */
const params = new URLSearchParams(location.search);
const style = params.get('style') as StyleName | null;
const screen = params.get('screen');

function Index() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-4xl font-(--font-weight-display) text-ink">Pick a look</h1>
        <p className="text-lg text-ink-muted">The same two screens in three styles. Only the look changes. Open each one, then pick the style you want to keep.</p>
      </header>
      {STYLE_NAMES.map((name, i) => (
        <section key={name} style={cssVariables(name)} className="flex flex-col gap-4 rounded-card border border-line bg-bg p-6 text-ink">
          <h2 className="font-display text-3xl font-(--font-weight-display) text-ink">
            {i + 1}. {STYLES[name].label}
          </h2>
          <p className="text-ink-muted">{STYLES[name].blurb}</p>
          <div className="flex flex-wrap gap-3">
            <a className="inline-flex min-h-12 items-center rounded-control bg-accent px-5 font-semibold text-accent-ink" href={`?style=${name}&screen=sort`}>
              Sorting a card (phone)
            </a>
            <a className="inline-flex min-h-12 items-center rounded-control border border-line bg-surface px-5 font-semibold text-ink" href={`?style=${name}&screen=wall`}>
              The wall (laptop)
            </a>
          </div>
        </section>
      ))}
    </main>
  );
}

const valid = style !== null && (STYLE_NAMES as readonly string[]).includes(style);
applyStyle(valid ? style : 'notebook');
const view = valid && screen === 'sort' ? <SortView {...SORT_SAMPLE} /> : valid && screen === 'wall' ? <WallView {...WALL_SAMPLE} /> : <Index />;

createRoot(document.getElementById('root')!).render(<StrictMode>{view}</StrictMode>);
