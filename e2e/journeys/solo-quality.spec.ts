/**
 * Slice 1 journeys (DRAFT until David locks them): S7, Q1 and Q2 for solo play, through the
 * real UI only. Q1 runs axe on every solo route at the size of the project the test runs in
 * (iPhone Safari is 393 × 852; the desktop projects run at 1440 × 900 here).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test('S7: a solo game opens no socket and sends no card text anywhere', async ({ page }) => {
  const sockets: string[] = [];
  const bodies: string[] = [];
  page.on('websocket', (ws) => sockets.push(ws.url()));
  page.on('request', (req) => {
    const body = req.postData();
    if (body) bodies.push(body);
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sort on your own' }).click();
  const value = await page.getByRole('heading', { level: 2 }).first().innerText();
  for (let i = 0; i < 10; i++) await page.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
  await page.reload();
  await expect(page.getByText('10 of 40 sorted')).toBeVisible();
  expect(sockets).toEqual([]);
  expect(bodies.join('\n')).not.toContain(value);
});

async function noOverflowOrSeriousIssues(page: Page, where: string) {
  const width = page.viewportSize()!.width;
  for (const box of await Promise.all((await page.getByRole('button').all()).map((b) => b.boundingBox()))) {
    if (box) expect(box.x + box.width, `${where}: a button runs off the right edge`).toBeLessThanOrEqual(width + 1);
  }
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
  expect(serious, where).toEqual([]);
}

test('Q1: every solo route has no overflow and no serious accessibility issue', async ({ page }, info) => {
  if (info.project.name.startsWith('desktop')) await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await noOverflowOrSeriousIssues(page, 'landing');
  await page.getByRole('button', { name: 'Sort on your own' }).click();
  await noOverflowOrSeriousIssues(page, 'round');
  for (let i = 0; i < 40; i++) await page.keyboard.press(i < 12 ? 'ArrowRight' : 'ArrowLeft');
  await noOverflowOrSeriousIssues(page, 'round done');
  await page.getByRole('button', { name: 'Continue' }).click();
  await noOverflowOrSeriousIssues(page, 'reflection');
  await page.getByRole('button', { name: 'Start round 2' }).click();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  await page.getByRole('button', { name: 'Continue' }).click();
  await noOverflowOrSeriousIssues(page, 'trim');
  const kept = page.getByRole('list', { name: 'Cards you kept' });
  for (let i = 0; i < 4; i++) await kept.getByRole('button', { name: /^Let go of / }).first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start round 3' }).click();
  for (let i = 0; i < 8; i++) await page.keyboard.press(i < 3 ? 'ArrowRight' : 'ArrowLeft');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Put your 3 in order' }).click();
  await noOverflowOrSeriousIssues(page, 'rank');
  await page.getByRole('button', { name: 'This is my order' }).click();
  await noOverflowOrSeriousIssues(page, 'result');
});

test('Q2: with reduced motion on, a released card does not slide back', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sort on your own' }).click();
  const card = page.getByRole('heading', { level: 2 }).first();
  const start = (await card.boundingBox())!;
  await page.mouse.move(start.x + 10, start.y + 10);
  await page.mouse.down();
  await page.mouse.move(start.x + 50, start.y + 10, { steps: 4 });
  await page.mouse.up();
  // A short drag is not a swipe: the card is back in place at once, with no slide.
  const after = (await card.boundingBox())!;
  expect(Math.abs(after.x - start.x)).toBeLessThan(2);
  await expect(page.getByText('0 of 40 sorted')).toBeVisible();
});
