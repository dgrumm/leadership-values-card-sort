/**
 * Slice 2b journeys (unhappy paths): N3, N4, N5, N6 and the mistyped code of N7 from
 * checks/slice-2b.yaml, through the real UI only.
 *
 * Journey tests drive only the real UI: no test hooks, no API calls, no storage (F12). Holding
 * a socket silent is the network misbehaving, the way a phone asleep does, the same kind of
 * thing as R1's going offline; nothing reaches into the page.
 *
 * Locked with the slice 2b checks: changing it needs the owner's approval.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const DEPLOYED = !!process.env['PREVIEW_URL'];
const within = (ms: number) => ({ timeout: DEPLOYED ? ms * 2 : ms });

const roster = (page: Page) => page.getByRole('list', { name: "Who's here" });
const progress = (page: Page) => page.getByRole('list', { name: 'Group progress' });
const card = (page: Page) => page.getByRole('heading', { level: 2 }).first();
const ownArea = (page: Page) => page.getByRole('main');
const sortedCount = (page: Page, n: number) => ownArea(page).getByText(`${n} of 40 sorted`);
const rowFor = (page: Page, name: string) => progress(page).getByRole('listitem').filter({ hasText: name });

async function create(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start a group session' }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Create session' }).click();
  await expect(roster(page)).toContainText(name);
  return (await page.getByLabel('Session code').innerText()).trim();
}

async function joinByCode(page: Page, code: string, name: string) {
  await page.goto('/');
  await page.getByLabel('Session code').fill(code);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join session' }).click();
}

async function hostAndGuest(browser: Browser): Promise<{ host: Page; guest: Page; hostContext: BrowserContext; guestContext: BrowserContext; code: string }> {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await create(host, 'Avery');
  await joinByCode(guest, code, 'Blake');
  await expect(roster(host)).toContainText('Blake');
  await expect(roster(guest)).toContainText('Avery');
  return { host, guest, hostContext, guestContext, code };
}

/** The facilitator's number for a player: "n of 40 sorted". */
async function countOnHost(host: Page, name: string): Promise<number> {
  const text = await rowFor(host, name).innerText();
  const match = text.match(/(\d+) of 40 sorted/);
  return match ? Number(match[1]) : 0;
}

test('N3: one player in two tabs: the other tab catches up, the count never goes back, a reload keeps the latest sort', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host, guest, guestContext, hostContext, code } = await hostAndGuest(browser);
  await host.getByRole('button', { name: 'Start the game' }).click();
  await expect(card(guest)).toBeVisible(within(2_000));
  for (let i = 0; i < 5; i++) await guest.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
  await expect(sortedCount(guest, 5)).toBeVisible();

  // The same person opens the session again in a second tab of the same browser.
  const second = await guestContext.newPage();
  await second.goto(`/s/${code}`);
  await expect(sortedCount(second, 5)).toBeVisible(within(5_000));

  // Watch the facilitator's number for Blake the whole time: it may only go up.
  const seen: number[] = [];
  const watching = (async () => {
    for (let i = 0; i < 60; i++) {
      seen.push(await countOnHost(host, 'Blake'));
      await host.waitForTimeout(100);
    }
  })();

  for (let i = 0; i < 3; i++) await second.keyboard.press('ArrowRight');
  await expect(sortedCount(second, 8)).toBeVisible();
  await expect(sortedCount(guest, 8)).toBeVisible(within(2_000));
  await guest.keyboard.press('ArrowLeft');
  await expect(sortedCount(guest, 9)).toBeVisible();
  await expect(sortedCount(second, 9)).toBeVisible(within(2_000));
  await expect(rowFor(host, 'Blake')).toContainText('9 of 40 sorted', within(2_000));
  await watching;
  for (let i = 1; i < seen.length; i++) expect(seen[i], `count went from ${seen[i - 1]} to ${seen[i]}`).toBeGreaterThanOrEqual(seen[i - 1]!);

  await second.reload();
  await expect(sortedCount(second, 9)).toBeVisible(within(5_000));
  await guest.reload();
  await expect(sortedCount(guest, 9)).toBeVisible(within(5_000));
  await Promise.all([hostContext.close(), guestContext.close()]);
});

test('N4: when the host leaves, players see the host is away, keep sorting, and see it clear when the host is back', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host, guest, hostContext, guestContext, code } = await hostAndGuest(browser);

  // In the lobby.
  await host.close();
  await expect(guest.getByText(/host is away/i)).toBeVisible(within(10_000));
  const back = await hostContext.newPage();
  await back.goto(`/s/${code}`);
  await expect(roster(back)).toContainText('Blake');
  await expect(guest.getByText(/host is away/i)).toHaveCount(0, within(5_000));

  // In play.
  await back.getByRole('button', { name: 'Start the game' }).click();
  await expect(card(guest)).toBeVisible(within(2_000));
  await back.close();
  await expect(guest.getByText(/host is away/i)).toBeVisible(within(10_000));
  await guest.keyboard.press('ArrowRight');
  await guest.keyboard.press('ArrowLeft');
  await expect(sortedCount(guest, 2)).toBeVisible();
  const again = await hostContext.newPage();
  await again.goto(`/s/${code}`);
  await expect(guest.getByText(/host is away/i)).toHaveCount(0, within(5_000));
  await expect(rowFor(again, 'Blake')).toContainText('2 of 40 sorted', within(5_000));
  await Promise.all([hostContext.close(), guestContext.close()]);
});

test("N5: the lobby counts only people who are here; someone who left shows as Away and Start waits", async ({ browser }) => {
  const { host, guest, hostContext, guestContext } = await hostAndGuest(browser);
  await expect(host.getByText('2 people here')).toBeVisible();
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled();

  await guest.getByRole('button', { name: 'Leave' }).click();
  await expect(host.getByText('1 person here')).toBeVisible(within(5_000));
  await expect(roster(host).getByRole('listitem').filter({ hasText: 'Blake' })).toContainText('Away');
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeDisabled();
  await expect(host.getByText('Waiting for someone to join')).toBeVisible();
  await Promise.all([hostContext.close(), guestContext.close()]);
});

test('N6: a connection that goes silent with no offline event is noticed within 35 s, and nothing sorted meanwhile is lost', async ({ browser }) => {
  test.setTimeout(120_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  // The guest's first connection will go silent on cue; later ones pass through untouched.
  let connections = 0;
  let silent = false;
  await guest.routeWebSocket(/\/api\/session\/[A-Z0-9]{6}\/ws$/, (ws) => {
    const mine = ++connections;
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      if (!(silent && mine === 1)) server.send(message);
    });
    server.onMessage((message) => {
      if (!(silent && mine === 1)) ws.send(message);
    });
  });

  const code = await create(host, 'Avery');
  await joinByCode(guest, code, 'Blake');
  await expect(roster(host)).toContainText('Blake');
  await host.getByRole('button', { name: 'Start the game' }).click();
  await expect(card(guest)).toBeVisible(within(2_000));
  await guest.keyboard.press('ArrowRight');
  await expect(rowFor(host, 'Blake')).toContainText('1 of 40 sorted', within(2_000));

  silent = true; // a phone asleep: the socket stays open, nothing goes through, no offline event
  for (let i = 0; i < 5; i++) await guest.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
  await expect(sortedCount(guest, 6)).toBeVisible();
  await expect(rowFor(host, 'Blake')).toContainText('6 of 40 sorted', within(40_000));
  expect(connections).toBeGreaterThan(1);
  await Promise.all([hostContext.close(), guestContext.close()]);
});

test('N7: a mistyped code says so in plain words within 5 s, and nothing keeps spinning', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Session code').fill('ZZZZZ2');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.getByLabel('Your name').fill('Blake');
  await page.getByRole('button', { name: 'Join session' }).click();
  await expect(page.getByText(/couldn't find a session/i)).toBeVisible(within(5_000));
  await expect(page.getByText('Connecting…')).toHaveCount(0);
});
