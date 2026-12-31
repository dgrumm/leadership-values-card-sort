import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../theme/tokens.css';
import { applyStyle, cssVariables, DEFAULT_STYLE, STYLE_NAMES, STYLES, type StyleName } from '../theme/styles';
import { SortView } from '../components/SortView';
import { WallView } from '../components/WallView';
import { SORT_SAMPLE, WALL_SAMPLE } from './data';

/**
 * Slice 0 look samples (F1). The same two screens in each style; only the theme differs.
 * samples.html?style=<name>&screen=sort|wall shows one screen; with no query it lists them.
 * The same views also open from a hash (#evening-sort), for hosts that drop query strings.
 */
type Choice = { style: StyleName; screen: 'sort' | 'wall' } | null;

function readChoice(): Choice {
  const params = new URLSearchParams(location.search);
  const [hashStyle, hashScreen] = location.hash.slice(1).split('-');
  const style = params.get('style') ?? hashStyle ?? '';
  const screen = params.get('screen') ?? hashScreen ?? '';
  if (!(STYLE_NAMES as readonly string[]).includes(style)) return null;
  if (screen !== 'sort' && screen !== 'wall') return null;
  return { style: style as StyleName, screen };
}

function Index() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-4xl font-(--font-weight-display) text-ink">The look</h1>
        <p className="text-lg text-ink-muted">The two sample screens in the look David picked. These are the reference pictures that the visual tests compare against.</p>
      </header>
      {STYLE_NAMES.map((name, i) => (
        <section key={name} style={cssVariables(name)} className="flex flex-col gap-4 rounded-card border border-line bg-bg p-6 text-ink">
          <h2 className="font-display text-3xl font-(--font-weight-display) text-ink">
            {i + 1}. {STYLES[name].label}
          </h2>
          <p className="text-ink-muted">{STYLES[name].blurb}</p>
          <div className="flex flex-wrap gap-3">
            <a className="inline-flex min-h-12 items-center rounded-control bg-accent px-5 font-semibold text-accent-ink" href={`#${name}-sort`}>
              Sorting a card (phone)
            </a>
            <a className="inline-flex min-h-12 items-center rounded-control border border-line bg-surface px-5 font-semibold text-ink" href={`#${name}-wall`}>
              The wall (laptop)
            </a>
          </div>
        </section>
      ))}
    </main>
  );
}

function Samples() {
  const [choice, setChoice] = useState(readChoice);
  useEffect(() => {
    const update = () => {
      setChoice(readChoice());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  applyStyle(choice ? choice.style : DEFAULT_STYLE);
  if (!choice) return <Index />;
  return (
    <>
      {location.hash && (
        <a className="block px-5 pt-3 text-sm font-semibold text-ink-muted underline" href="#looks">
          All looks
        </a>
      )}
      {choice.screen === 'sort' ? <SortView {...SORT_SAMPLE} /> : <WallView {...WALL_SAMPLE} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Samples />
  </StrictMode>,
);
