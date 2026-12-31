/**
 * Slice 1 journeys (DRAFT until David locks them): a solo game through the real UI only.
 * S1 to S6 from checks/slice-1.yaml, plus the visible parts of the locked design checks
 * I3 (where am I), I4 (blocked kindly) and I5 (one-tap undo).
 *
 * Journey tests drive only the real UI: no test hooks, no API calls, no storage (F12).
 */
import { expect, test, type Page } from '@playwright/test';

const card = (page: Page) => page.getByRole('heading', { level: 2 }).first();
const sorted = (page: Page, n: number, total: number) => expect(page.getByText(`${n} of ${total} sorted`)).toBeVisible();

async function startSolo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sort on your own' }).click();
  await expect(page.getByText(/Round 1 of 3/)).toBeVisible();
}

/** Sorts every card left in the round with the arrow keys, keeping the first `keep`. */
async function sortRound(page: Page, total: number, keep: number) {
  for (let i = 0; i < total; i++) {
    await page.keyboard.press(i < keep ? 'ArrowRight' : 'ArrowLeft');
    await sorted(page, i + 1, total);
  }
  await expect(page.getByRole('heading', { name: "That's every card in this round" })).toBeVisible();
}

async function pressContinue(page: Page) {
  const button = page.getByRole('button', { name: 'Continue' });
  await expect(button).toBeEnabled();
  await button.click();
}

/** Plays to the Top 8 trim with 12 kept. */
async function toTrim(page: Page) {
  await startSolo(page);
  await sortRound(page, 40, 12);
  await pressContinue(page);
  await page.getByRole('button', { name: 'Start round 2' }).click();
  await sortRound(page, 12, 12);
  await pressContinue(page);
  await expect(page.getByRole('heading', { name: 'Narrow it down' })).toBeVisible();
}

async function trimToEight(page: Page) {
  const kept = page.getByRole('list', { name: 'Cards you kept' });
  for (let i = 0; i < 4; i++) await kept.getByRole('button', { name: /^Let go of / }).first().click();
  await pressContinue(page);
}

/** Plays to the ranking screen with 3 cards. */
async function toRank(page: Page) {
  await toTrim(page);
  await trimToEight(page);
  await page.getByRole('button', { name: 'Start round 3' }).click();
  await sortRound(page, 8, 3);
  await pressContinue(page);
  await page.getByRole('button', { name: 'Put your 3 in order' }).click();
  await expect(page.getByRole('heading', { name: 'Which matters most?' })).toBeVisible();
}

/** The ranking as it reads on screen, top first. */
async function rankingNames(page: Page): Promise<string[]> {
  const handles = await page.getByRole('list', { name: 'Your ranking' }).getByRole('button', { name: /, number \d/ }).all();
  return Promise.all(handles.map(async (b) => ((await b.getAttribute('aria-label')) ?? '').split(',')[0]!));
}

test('S1: the first card shows one tap from the landing page, with the round and kept count (I3)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sort on your own' }).click();
  await expect(card(page)).toBeVisible();
  await expect(page.getByText(/Round 1 of 3/)).toBeVisible();
  await expect(page.getByText(/^Kept 0, keep as many as you like/)).toBeVisible();
});

test('S2: keep and let go by tap', async ({ page }) => {
  await startSolo(page);
  await page.getByRole('button', { name: /Keep/ }).click();
  await page.getByRole('button', { name: /Let go/ }).click();
  await sorted(page, 2, 40);
  await expect(page.getByText(/^Kept 1, keep/)).toBeVisible();
});

test('S2: keep and let go by keyboard', async ({ page }) => {
  await startSolo(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await sorted(page, 2, 40);
  await expect(page.getByText(/^Kept 1, keep/)).toBeVisible();
});

test('S2: keep and let go by swipe', async ({ page }) => {
  await startSolo(page);
  for (const [dx, kept] of [[220, 1], [-220, 1]] as const) {
    const box = (await card(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y, { steps: 5 });
    await page.mouse.move(x + dx, y, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByText(new RegExp(`^Kept ${kept}, keep`))).toBeVisible();
  }
  await sorted(page, 2, 40);
});

test('I5: a mis-tap is undone in one tap and the same card comes back', async ({ page }) => {
  await startSolo(page);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByText('Nothing to undo yet')).toBeVisible();
  const first = await card(page).innerText();
  await page.getByRole('button', { name: /Keep/ }).click();
  await expect(card(page)).not.toHaveText(first);
  await page.getByRole('button', { name: /Undo/ }).click();
  await expect(card(page)).toHaveText(first);
  await sorted(page, 0, 40);
});

test('S3: more than 8 kept in the Top 8 round opens trim; Continue waits with a reason (I4)', async ({ page }) => {
  await toTrim(page);
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await expect(page.getByText('Let go of 4 more to continue')).toBeVisible();
  await trimToEight(page);
  await expect(page.getByText('What do the cards you kept have in common?')).toBeVisible();
});

test('S3: 8 or fewer kept in the Top 8 round goes straight on', async ({ page }) => {
  await startSolo(page);
  await sortRound(page, 40, 12);
  await pressContinue(page);
  await page.getByRole('button', { name: 'Start round 2' }).click();
  await sortRound(page, 12, 6);
  await pressContinue(page);
  await expect(page.getByText('What do the cards you kept have in common?')).toBeVisible();
});

test('S4: ranking by drag and by keyboard carries to the result', async ({ page }) => {
  await toRank(page);
  const list = page.getByRole('list', { name: 'Your ranking' });
  const [a, b, c] = await rankingNames(page);

  // Drag the last card to the top.
  const handles = list.getByRole('button', { name: /, number \d/ });
  const from = (await handles.nth(2).boundingBox())!;
  const to = (await handles.nth(0).boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + from.height / 2 - 10, { steps: 3 });
  await page.mouse.move(to.x + 20, to.y + 4, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => rankingNames(page)).toEqual([c, a, b]);

  // Keyboard: pick up the second card with Space, move it down, drop it.
  await list.getByRole('button', { name: new RegExp(`^${a}, number 2`) }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect.poll(() => rankingNames(page)).toEqual([c, b, a]);

  await page.getByRole('button', { name: 'This is my order' }).click();
  const result = page.getByRole('list', { name: 'Your values, in order' }).getByRole('listitem');
  await expect(result.nth(0)).toContainText(c!);
  await expect(result.nth(1)).toContainText(b!);
  await expect(result.nth(2)).toContainText(a!);
});

test('S5: a refresh mid-round resumes the exact card and counts', async ({ page }) => {
  await startSolo(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  const now = await card(page).innerText();
  await page.reload();
  await expect(card(page)).toHaveText(now);
  await sorted(page, 3, 40);
  await expect(page.getByText(/^Kept 2, keep/)).toBeVisible();
});

test('S5: a refresh on trim keeps what was let go', async ({ page }) => {
  await toTrim(page);
  await page.getByRole('list', { name: 'Cards you kept' }).getByRole('button', { name: /^Let go of / }).first().click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Narrow it down' })).toBeVisible();
  await expect(page.getByText('Let go of 3 more to continue')).toBeVisible();
});

test('S5: a refresh on rank and on the result keeps the order', async ({ page }) => {
  await toRank(page);
  const [a, b, c] = await rankingNames(page);
  await page.getByRole('list', { name: 'Your ranking' }).getByRole('button', { name: `Move ${c} up` }).click();
  await page.reload();
  await expect.poll(() => rankingNames(page)).toEqual([a, c, b]);
  await page.getByRole('button', { name: 'This is my order' }).click();
  await page.reload();
  const result = page.getByRole('list', { name: 'Your values, in order' }).getByRole('listitem');
  await expect(result.nth(1)).toContainText(c!);
});

test('S6: a full solo game with the keyboard only', async ({ page }) => {
  const tabTo = async (name: string | RegExp) => {
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      const focused = page.locator(':focus');
      const label = `${(await focused.getAttribute('aria-label')) ?? ''} ${(await focused.textContent()) ?? ''}`;
      if (typeof name === 'string' ? label.includes(name) : name.test(label.trim())) return;
    }
    throw new Error(`could not tab to ${String(name)}`);
  };
  const keyContinue = async () => {
    await expect(page.getByRole('button', { name: 'Continue' })).toBeFocused();
    await page.keyboard.press('Enter');
  };

  await page.goto('/');
  await tabTo('Sort on your own');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Round 1 of 3/)).toBeVisible();

  for (let i = 0; i < 40; i++) await page.keyboard.press(i < 12 ? 'ArrowRight' : 'ArrowLeft');
  await keyContinue();
  await tabTo('Start round 2');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  await keyContinue();
  for (let i = 0; i < 4; i++) {
    await tabTo(/^Let go of /);
    await page.keyboard.press('Enter');
  }
  await tabTo(/Continue$/);
  await page.keyboard.press('Enter');
  await tabTo('Start round 3');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 8; i++) await page.keyboard.press(i < 3 ? 'ArrowRight' : 'ArrowLeft');
  await keyContinue();
  await tabTo('Put your 3 in order');
  await page.keyboard.press('Enter');
  await tabTo('This is my order');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Your top 3' })).toBeVisible();
});
