/**
 * The three sample styles for slice 0 (F1). Only these values differ between them; every
 * screen and component is the same. After David picks one (F4) the other two are deleted.
 *
 * This file is the single source of truth: the runtime sets these as CSS variables, and
 * styles.test.ts checks every text and background pair against WCAG AA (F2).
 */
export const STYLE_NAMES = ['notebook', 'evening', 'studio'] as const;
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
  notebook: {
    label: 'Notebook',
    blurb: 'Warm paper and ink. Quiet and personal, like writing in a journal.',
    colors: {
      bg: '#F5EFE4',
      surface: '#FFFCF6',
      surfaceRaised: '#FFFFFF',
      ink: '#2A251F',
      inkMuted: '#6B6157',
      accent: '#9C4221',
      accentInk: '#FFFCF6',
      keep: '#2F5D50',
      keepInk: '#FFFCF6',
      border: '#DCD1BF',
      focus: '#1F5FAD',
      highlight: '#F1E3C8',
    },
    fontDisplay: '"Fraunces", Georgia, serif',
    fontBody: '"Geist Sans", system-ui, sans-serif',
    displayWeight: '600',
    radiusCard: '14px',
    radiusControl: '999px',
    shadowCard: '0 1px 0 rgb(42 37 31 / 6%), 0 12px 32px rgb(42 37 31 / 12%)',
  },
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
  studio: {
    label: 'Studio',
    blurb: 'Crisp white, strong type and one bold colour. Clear on a projector across a room.',
    colors: {
      bg: '#F4F4F2',
      surface: '#FFFFFF',
      surfaceRaised: '#FFFFFF',
      ink: '#141416',
      inkMuted: '#55555C',
      accent: '#0B6E66',
      accentInk: '#FFFFFF',
      keep: '#14141A',
      keepInk: '#FFFFFF',
      border: '#D9D9DE',
      focus: '#C2410C',
      highlight: '#E3F1EF',
    },
    fontDisplay: '"Geist Sans", system-ui, sans-serif',
    fontBody: '"Geist Sans", system-ui, sans-serif',
    displayWeight: '700',
    radiusCard: '6px',
    radiusControl: '6px',
    shadowCard: '0 1px 2px rgb(20 20 22 / 8%), 0 4px 16px rgb(20 20 22 / 6%)',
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

export const DEFAULT_STYLE: StyleName = 'notebook';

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
