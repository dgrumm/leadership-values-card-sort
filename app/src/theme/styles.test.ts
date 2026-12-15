/** F2 (slice 0, locked): every text and background pair in each sample meets AA contrast. */
import { describe, expect, it } from 'vitest';
import { MINIMUM, contrastRatio } from './contrast';
import { STYLE_NAMES, STYLES, TEXT_PAIRS } from './styles';

describe('AA contrast for every sample style (F2)', () => {
  it('knows the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  for (const name of STYLE_NAMES) {
    for (const [text, background, level] of TEXT_PAIRS) {
      it(`${name}: ${text} on ${background} meets ${level}`, () => {
        const ratio = contrastRatio(STYLES[name].colors[text], STYLES[name].colors[background]);
        expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(MINIMUM[level]);
      });
    }
  }

  it('every style defines the same tokens, so only the theme differs between samples', () => {
    const keys = (n: (typeof STYLE_NAMES)[number]) => Object.keys(STYLES[n].colors).sort();
    for (const name of STYLE_NAMES) expect(keys(name)).toEqual(keys(STYLE_NAMES[0]));
  });
});
