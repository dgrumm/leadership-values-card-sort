/**
 * Slice 2 journeys (locked by David, Dec 25): R1 and R2 from checks/slice-2.yaml,
 * through the real UI only. The network cut is the browser going offline, the way a phone
 * loses signal; nothing reaches into the page (F12).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';

const roster = (page: Page) => page.getByRole('list', { name: "Who's here" });
const progress = (page: Page) => page.getByRole('list', { name: 'Group progress' });
const card = (page: Page) => page.getByRole('heading', { level: 2 }).first();
const sorted = (page: Page, n: number) => expect(page.getByText(`${n} of 40 sorted`)).toBeVisible();

async function startedGame(browser: Browser) {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  await host.goto('/');
  await host.getByRole('button', { name: 'Start a group session' }).click();
  await host.getByLabel('Your name').fill('Avery');
  await host.getByRole('button', { name: 'Create session' }).click();
  const code = (await host.getByLabel('Session code').innerText()).trim();

  await guest.goto('/');
  await guest.getByLabel('Session code').fill(code);
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await guest.getByLabel('Your name').fill('Blake');
  await guest.getByRole('button', { name: 'Join session' }).click();
  await expect(roster(host)).toContainText('Blake');

  await host.getByRole('button', { name: 'Start the game' }).click();
  await expect(card(guest)).toBeVisible();
  await expect(card(host)).toBeVisible();
  return { host, guest, guestContext, close: () => Promise.all([hostContext.close(), guestContext.close()]) };
}

test('R1: offline for 60 s, a player sorts 10 cards; after reconnect nothing is lost and the facilitator sees it within 5 s', async ({ browser }) => {
  test.setTimeout(180_000);
  const { host, guest, guestContext, close } = await startedGame(browser);
  const row = progress(host).getByRole('listitem').filter({ hasText: 'Blake' });

  for (let i = 0; i < 2; i++) await guest.keyboard.press('ArrowRight');
  await expect(row).toContainText('2 of 40 sorted');

  await guestContext.setOffline(true);
  // The player is told in plain words, and can keep sorting (I5).
  await expect(guest.getByText(/offline/i)).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await guest.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
    await sorted(guest, 3 + i);
  }
  await guest.waitForTimeout(60_000);
  await guestContext.setOffline(false);

  await expect(row).toContainText('12 of 40 sorted', { timeout: 5_000 });
  await sorted(guest, 12);
  await expect(guest.getByText(/offline/i)).toHaveCount(0);
  // One Blake, not a ghost and a new copy.
  await expect(progress(host).getByRole('listitem').filter({ hasText: 'Blake' })).toHaveCount(1);
  await close();
});

test('R2: the facilitator refreshes mid-round and keeps the role', async ({ browser }) => {
  const { host, guest, close } = await startedGame(browser);
  for (let i = 0; i < 3; i++) await host.keyboard.press(i === 1 ? 'ArrowLeft' : 'ArrowRight');
  await sorted(host, 3);
  const now = (await card(host).innerText()).trim();

  await host.reload();
  await expect(card(host)).toHaveText(now);
  await sorted(host, 3);
  await expect(progress(host).getByRole('listitem').filter({ hasText: 'Blake' })).toBeVisible();

  // The guest is still a player: one tap shows up on the facilitator's screen, not theirs.
  await guest.keyboard.press('ArrowRight');
  await expect(progress(host).getByRole('listitem').filter({ hasText: 'Blake' })).toContainText('1 of 40 sorted');
  await expect(progress(guest)).toHaveCount(0);
  await close();
});
