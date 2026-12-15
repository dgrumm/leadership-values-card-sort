/**
 * The app's look. Slice 0 showed three sample styles (F1); David picked Evening on Dec 14 and
 * the other two were removed (F4). They are in git history (commit 3895f14) and may come back
 * as choices in a later slice, after the 12-player test: a style is just one more entry here,
 * so every colour, font and radius must keep coming from these tokens.
 *
 * This file is the single source of truth: the runtime sets these as CSS variables, and
 * styles.test.ts checks every text and background pair against WCAG AA (F2).
 */
export const STYLE_NAMES = ['evening'] as const;
export type StyleName = (typeof STYLE_NAMES)[number];

export interface StyleTokens {
  label: string;
  blurb: string;
  colors: {
    bg: string;
    surface: string;
    surfaceRaised: string;
    ink: string;
    inkMuted: string;
    accent: string;
    accentInk: string;
    keep: string;
    keepInk: string;
    border: string;
    focus: string;
    highlight: string;
  };
  fontDisplay: string;
  fontBody: string;
  displayWeight: string;
  radiusCard: string;
  radiusControl: string;
  shadowCard: string;
}

export const STYLES: Record<StyleName, StyleTokens> = {
  evening: {
    label: 'Evening',
    blurb: 'Deep blue dusk with warm amber light. Calm, close and easy on the eyes on a video call.',
    colors: {
      bg: '#14172B',
      surface: '#1F2440',
      surfaceRaised: '#2A3052',
      ink: '#EEEBF7',
      inkMuted: '#B3AECB',
      accent: '#F2B562',
      accentInk: '#1A1408',
      keep: '#8FD4B8',
      keepInk: '#0D2219',
      border: '#3A4068',
      focus: '#9CC3FF',
      highlight: '#2E2A4A',
    },
    fontDisplay: '"Fraunces", Georgia, serif',
    fontBody: '"Geist Sans", system-ui, sans-serif',
    displayWeight: '400',
    radiusCard: '20px',
    radiusControl: '14px',
    shadowCard: '0 0 0 1px rgb(255 255 255 / 6%), 0 18px 40px rgb(0 0 0 / 45%)',
  },
};

type ColorKey = keyof StyleTokens['colors'];

/**
 * Every text-on-background pairing the screens use. Add a pairing here before using it;
 * the contrast test reads this list.
 */
export const TEXT_PAIRS: ReadonlyArray<[text: ColorKey, background: ColorKey, minimum: 'AA' | 'AA-large' | 'UI']> = [
  ['ink', 'bg', 'AA'],
  ['ink', 'surface', 'AA'],
  ['ink', 'surfaceRaised', 'AA'],
  ['ink', 'highlight', 'AA'],
  ['inkMuted', 'bg', 'AA'],
  ['inkMuted', 'surface', 'AA'],
  ['inkMuted', 'surfaceRaised', 'AA'],
  ['inkMuted', 'highlight', 'AA'],
  ['accentInk', 'accent', 'AA'],
  ['keepInk', 'keep', 'AA'],
  ['accent', 'surface', 'AA'],
  ['accent', 'bg', 'AA'],
  ['focus', 'bg', 'UI'],
  ['focus', 'surface', 'UI'],
];

export const DEFAULT_STYLE: StyleName = 'evening';

export function cssVariables(name: StyleName): Record<string, string> {
  const s = STYLES[name];
  const vars: Record<string, string> = {
    '--vc-font-display': s.fontDisplay,
    '--vc-font-body': s.fontBody,
    '--vc-display-weight': s.displayWeight,
    '--vc-radius-card': s.radiusCard,
    '--vc-radius-control': s.radiusControl,
    '--vc-shadow-card': s.shadowCard,
  };
  for (const [key, value] of Object.entries(s.colors)) vars[`--vc-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = value;
  return vars;
}

export function applyStyle(name: StyleName, root: HTMLElement = document.documentElement): void {
  for (const [key, value] of Object.entries(cssVariables(name))) root.style.setProperty(key, value);
  root.dataset['style'] = name;
  root.style.colorScheme = name === 'evening' ? 'dark' : 'light';
}
