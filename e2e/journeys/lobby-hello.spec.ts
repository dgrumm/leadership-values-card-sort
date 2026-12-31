/**
 * F14 (slice 0, locked): two browsers open the app, one creates a session through the real
 * landing page, the other joins by code, and each sees the other's name in the lobby
 * within 2 s.
 *
 * Journey tests drive only the real UI. No test hooks, no direct API calls, no dev-only
 * buttons: `pnpm lint` fails any file in e2e/journeys that tries (F12).
 */
import { expect, test } from '@playwright/test';

const WITHIN_2S = { timeout: 2_000 };

test('a host and a guest meet in the lobby', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  // The host starts a group session from the landing page.
  await host.goto('/');
  await host.getByRole('button', { name: 'Start a group session' }).click();
  await host.getByLabel('Your name').fill('Avery');
  await host.getByRole('button', { name: 'Create session' }).click();

  const hostRoster = host.getByRole('list', { name: "Who's here" });
  await expect(hostRoster).toContainText('Avery');
  const code = (await host.getByLabel('Session code').innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  // The guest types the code on the landing page and joins.
  await guest.goto('/');
  await guest.getByLabel('Session code').fill(code);
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await guest.getByLabel('Your name').fill('Blake');
  await guest.getByRole('button', { name: 'Join session' }).click();

  // From the moment the guest presses Join session, both lobbies show both names within 2 s.
  const guestRoster = guest.getByRole('list', { name: "Who's here" });
  await expect(guestRoster).toContainText('Blake', WITHIN_2S);
  await expect(guestRoster).toContainText('Avery', WITHIN_2S);
  await expect(hostRoster).toContainText('Blake', WITHIN_2S);

  await hostContext.close();
  await guestContext.close();
});
