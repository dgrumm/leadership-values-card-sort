/**
 * Slice 2 journeys (locked by David, Dec 25): group core through the real UI only.
 * G1 to G4, G6 and G7 from checks/slice-2.yaml. Q4 runs this same file against the deployed
 * preview (PREVIEW_URL set), where every time limit doubles.
 *
 * Journey tests drive only the real UI: no test hooks, no API calls, no storage (F12).
 * Reading the socket frames a page receives is watching, not steering, and is how G4 proves
 * that no other screen is sent a player's card names.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const DEPLOYED = !!process.env['PREVIEW_URL'];
const within = (ms: number) => ({ timeout: DEPLOYED ? ms * 2 : ms });

interface Player {
  name: string;
  context: BrowserContext;
  page: Page;
}

async function open(browser: Browser, name: string): Promise<Player> {
  const context = await browser.newContext();
  return { name, context, page: await context.newPage() };
}

const roster = (page: Page) => page.getByRole('list', { name: "Who's here" });
const progress = (page: Page) => page.getByRole('list', { name: 'Group progress' });
const card = (page: Page) => page.getByRole('heading', { level: 2 }).first();
const wall = (page: Page, name: string) => page.getByRole('article', { name: `${name}'s final cards` });

/** The facilitator creates a session from the landing page and reads its code. */
async function create(host: Player): Promise<string> {
  await host.page.goto('/');
  await host.page.getByRole('button', { name: 'Start a group session' }).click();
  await host.page.getByLabel('Your name').fill(host.name);
  await host.page.getByRole('button', { name: 'Create session' }).click();
  await expect(roster(host.page)).toContainText(host.name);
  return (await host.page.getByLabel('Session code').innerText()).trim();
}

async function joinByCode(player: Player, code: string) {
  await player.page.goto('/');
  await player.page.getByLabel('Session code').fill(code);
  await player.page.getByRole('button', { name: 'Join', exact: true }).click();
  await player.page.getByLabel('Your name').fill(player.name);
  await player.page.getByRole('button', { name: 'Join session' }).click();
}

async function joinByLink(player: Player, link: string) {
  await player.page.goto(link);
  await player.page.getByLabel('Your name').fill(player.name);
  await player.page.getByRole('button', { name: 'Join session' }).click();
}

/** A session with a facilitator and the named players, all in the lobby. */
async function lobbyWith(browser: Browser, hostName: string, names: string[]) {
  const host = await open(browser, hostName);
  const code = await create(host);
  const players: Player[] = [];
  for (const name of names) {
    const player = await open(browser, name);
    await joinByCode(player, code);
    await expect(roster(player.page)).toContainText(name);
    players.push(player);
  }
  for (const name of names) await expect(roster(host.page)).toContainText(name);
  return { host, players, code };
}

async function start(host: Player) {
  await host.page.getByRole('button', { name: 'Start the game' }).click();
}

/**
 * The player's own sorting area. The facilitator's screen also shows everyone else's counts
 * (G4), outside this area, so counts are read here to mean this player's own (relocked Dec 26).
 */
const ownArea = (page: Page) => page.getByRole('main');

async function sortRound(page: Page, total: number, keep: number) {
  for (let i = 0; i < total; i++) {
    await page.keyboard.press(i < keep ? 'ArrowRight' : 'ArrowLeft');
    await expect(ownArea(page).getByText(`${i + 1} of ${total} sorted`)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** Plays a whole game to the result (8 of 40, all 8, then 3 of 8) and returns the final order. */
async function playToResult(page: Page): Promise<string[]> {
  await expect(ownArea(page).getByText(/Round 1 of 3/)).toBeVisible();
  await sortRound(page, 40, 8);
  await page.getByRole('button', { name: 'Start round 2' }).click();
  await sortRound(page, 8, 8);
  await page.getByRole('button', { name: 'Start round 3' }).click();
  await sortRound(page, 8, 3);
  await page.getByRole('button', { name: 'Put your 3 in order' }).click();
  await page.getByRole('button', { name: 'This is my order' }).click();
  const items = page.getByRole('list', { name: 'Your values, in order' }).getByRole('listitem');
  await expect(items).toHaveCount(3);
  return Promise.all((await items.all()).map(async (item) => (await item.innerText()).replace(/^\s*\d+\s*/, '').split('\n')[0]!.trim()));
}

async function closeAll(...players: Player[]) {
  for (const p of players) await p.context.close();
}

test('G1: a facilitator creates a game; 3 players join by code and by link; all 4 rosters match within 2 s', async ({ browser }) => {
  const host = await open(browser, 'Avery');
  const code = await create(host);
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  const link = (await host.page.getByLabel('Invite link').innerText()).trim();
  expect(link).toMatch(new RegExp(`/join/${code}$`));

  const blake = await open(browser, 'Blake');
  const casey = await open(browser, 'Casey');
  const drew = await open(browser, 'Drew');
  await joinByCode(blake, code);
  await joinByCode(casey, code);
  await joinByLink(drew, link);

  // From Drew's last tap, every roster holds the same 4 people within 2 s.
  const everyone = [host, blake, casey, drew];
  for (const viewer of everyone) {
    await expect(roster(viewer.page).getByRole('listitem')).toHaveCount(4, within(2_000));
    for (const person of everyone) await expect(roster(viewer.page)).toContainText(person.name, within(2_000));
  }
  await closeAll(...everyone);
});

test('G2: two players with the same name both appear, distinct', async ({ browser }) => {
  const { host, players } = await lobbyWith(browser, 'Avery', ['Sam', 'Sam']);
  for (const viewer of [host, ...players]) {
    const sams = roster(viewer.page).getByRole('listitem').filter({ hasText: 'Sam' });
    await expect(sams).toHaveCount(2, within(2_000));
    const [first, second] = await Promise.all([sams.nth(0).innerText(), sams.nth(1).innerText()]);
    expect(first.replace(/\(you\)/, '').trim()).not.toEqual(second.replace(/\(you\)/, '').trim());
  }
  // Each Sam is marked as themself, and on a different entry.
  const mine = await Promise.all(players.map((p) => roster(p.page).getByRole('listitem').filter({ hasText: '(you)' }).innerText()));
  expect(mine[0]).not.toEqual(mine[1]);
  await closeAll(host, ...players);
});

test('G3: when the facilitator starts, every first card appears within 2 s', async ({ browser }) => {
  const { host, players } = await lobbyWith(browser, 'Avery', ['Blake', 'Casey', 'Drew']);
  // Only the facilitator can start.
  for (const p of players) await expect(p.page.getByRole('button', { name: 'Start the game' })).toHaveCount(0);
  await start(host);
  for (const p of [host, ...players]) {
    await expect(card(p.page)).toBeVisible(within(2_000));
    await expect(p.page.getByText(/Round 1 of 3/)).toBeVisible(within(2_000));
  }
  await closeAll(host, ...players);
});

test("G4: each decision updates that player's count on the facilitator's screen within 2 s, and nobody else is sent their cards", async ({ browser }) => {
  // Every frame the facilitator's and Casey's pages receive, from their first visit, kept as
  // text without the shared deck (the deck is the same for everyone and sits in the setup).
  const received: string[] = [];
  const record = (viewer: Player) =>
    viewer.page.on('websocket', (ws) =>
      ws.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        delete message.state?.config;
        delete message.patch?.config;
        received.push(JSON.stringify(message));
      }),
    );
  const host = await open(browser, 'Avery');
  record(host);
  const code = await create(host);
  const blake = await open(browser, 'Blake');
  const casey = await open(browser, 'Casey');
  record(casey);
  await joinByCode(blake, code);
  await joinByCode(casey, code);
  for (const name of ['Blake', 'Casey']) await expect(roster(host.page)).toContainText(name);
  const players = [blake, casey];

  await start(host);
  await expect(card(blake.page)).toBeVisible(within(2_000));
  const row = progress(host.page).getByRole('listitem').filter({ hasText: 'Blake' });
  const kept: string[] = [];
  for (let n = 1; n <= 3; n++) {
    kept.push((await card(blake.page).innerText()).trim());
    await blake.page.keyboard.press('ArrowRight');
    await expect(row).toContainText(`${n} of 40 sorted`, within(2_000));
  }

  // Players never see each other's progress (I3), and no other page was sent Blake's cards.
  await expect(progress(casey.page)).toHaveCount(0);
  await expect(progress(blake.page)).toHaveCount(0);
  for (const value of kept) expect(received.join('\n')).not.toContain(value);
  await closeAll(host, ...players);
});

test('G6 and G7: a reveal reaches every other wall in order; un-reveal removes it and re-reveal brings it back', async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, players } = await lobbyWith(browser, 'Avery', ['Blake', 'Casey']);
  const [blake, casey] = players as [Player, Player];
  await start(host);

  const [order] = await Promise.all([playToResult(blake.page), playToResult(casey.page), playToResult(host.page)]);
  // Casey and the facilitator keep theirs private and go to the wall.
  for (const viewer of [casey, host]) await viewer.page.getByRole('button', { name: 'Keep it to myself' }).click();
  for (const viewer of [casey, host]) await expect(viewer.page.getByRole('heading', { name: 'Final cards' })).toBeVisible();

  // G6: Blake shares; within 2 s every other wall shows Blake's exact cards in order.
  await blake.page.getByRole('button', { name: 'Share with the group' }).click();
  for (const viewer of [casey, host]) {
    const items = wall(viewer.page, 'Blake').getByRole('listitem');
    await expect(items).toHaveCount(3, within(2_000));
    for (let i = 0; i < 3; i++) await expect(items.nth(i)).toContainText(order![i]!);
  }

  // G7: un-share removes the plaque from every wall; share again brings it back.
  await blake.page.getByRole('button', { name: 'Stop sharing' }).click();
  for (const viewer of [casey, host]) await expect(wall(viewer.page, 'Blake')).toHaveCount(0, within(2_000));
  await blake.page.getByRole('button', { name: 'Share again' }).click();
  for (const viewer of [casey, host]) {
    const items = wall(viewer.page, 'Blake').getByRole('listitem');
    await expect(items).toHaveCount(3, within(2_000));
    for (let i = 0; i < 3; i++) await expect(items.nth(i)).toContainText(order![i]!);
  }
  await closeAll(host, ...players);
});
