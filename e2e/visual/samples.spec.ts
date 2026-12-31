/**
 * F1: sample looks, the same two screens, real deck text. Only the theme differs.
 * Each screen is saved as a picture per engine so David can compare them side by side:
 *   test-results/samples/<project>/<style>-<screen>.png
 */
import { expect, test } from '@playwright/test';

// David picked Evening (F4); the other sample styles were removed.
const STYLES = ['evening'] as const;
const SCREENS = [
  { screen: 'sort', viewport: { width: 390, height: 844 }, expectText: 'Courage' },
  { screen: 'wall', viewport: { width: 1440, height: 900 }, expectText: 'Maya' },
] as const;

for (const { screen, viewport, expectText } of SCREENS) {
  test.describe(`${screen} sample`, () => {
    test.use({ viewport });
    for (const style of STYLES) {
      test(`${style} ${screen}`, async ({ page }, testInfo) => {
        await page.goto(`/samples?style=${style}&screen=${screen}`);
        await expect(page.getByText(expectText).first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('html')).toHaveAttribute('data-style', style);
        await page.screenshot({ path: `test-results/samples/${testInfo.project.name}/${style}-${screen}.png`, fullPage: true });
      });
    }
  });
}
