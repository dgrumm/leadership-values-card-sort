/**
 * F5: once David picks a look (F4), its two screens are the reference pictures and any drift
 * fails. Until then there is nothing to compare against, so this is skipped.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const pickFile = path.join(import.meta.dirname, 'picked-style.txt');
const picked = existsSync(pickFile) ? readFileSync(pickFile, 'utf8').trim() : '';

test.describe('picked look stays as approved', () => {
  test.skip(!picked, 'No look picked yet (F4).');

  test('sort screen at phone size', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/samples.html?style=${picked}&screen=sort`);
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot('sort.png', { fullPage: true, maxDiffPixelRatio: 0.001 });
  });

  test('reveal wall at laptop size', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/samples.html?style=${picked}&screen=wall`);
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot('wall.png', { fullPage: true, maxDiffPixelRatio: 0.001 });
  });
});
