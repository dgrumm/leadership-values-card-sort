/**
 * Slice 2b checks (unhappy paths), in the browser model (jsdom), against a stand-in server
 * that runs the real reducer (fake-session.ts). N1, N2, N4 to N8 from checks/slice-2b.yaml.
 * The real-browser versions are in e2e/journeys/unhappy-paths.spec.ts.
 *
 * Locked with the slice 2b checks: changing it needs the owner's approval.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameConfig } from '@values-cards/shared';
import { App } from '../App';
import { FakeSessionServer } from './fake-session';

// Some checks give the app 10 s; each test still fails on a real hang.
vi.setConfig({ testTimeout: 30_000 });

let server: FakeSessionServer;
let uninstall: () => void;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  server = new FakeSessionServer();
  uninstall = server.install();
});
afterEach(() => {
  cleanup();
  uninstall();
  vi.useRealTimers();
});

const SOON = { timeout: 5_000 };
/** A raw error code or a piece of JSON is not plain words. */
const RAW = /[A-Z]{2,}_[A-Z]{2,}|[{}]|\bAUTH\b|\bFORBIDDEN\b|\bLOCKED\b/;
const main = () => screen.getByRole('main');
const sortedText = (n: number) => `${n} of 40 sorted`;

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
}

/** The player in this test joins by code; the host is another device. Returns the host's id. */
async function joinAsGuest(name = 'Blake'): Promise<string> {
  const host = server.joinOther('Avery', { host: true });
  render(<App />);
  type('Session code', server.code);
  fireEvent.click(screen.getByRole('button', { name: 'Join', exact: true } as never));
  type('Your name', name);
  fireEvent.click(screen.getByRole('button', { name: 'Join session' }));
  await screen.findByRole('list', { name: "Who's here" }, SOON);
  return host;
}

/** The player in this test is the host. Returns nothing; others join through the server. */
async function createAsHost(name = 'Avery') {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Start a group session' }));
  type('Your name', name);
  fireEvent.click(screen.getByRole('button', { name: 'Create session' }));
  const list = await screen.findByRole('list', { name: "Who's here" }, SOON);
  await waitFor(() => expect(list.textContent).toContain(name), SOON);
}

async function guestInPlay(): Promise<string> {
  const host = await joinAsGuest();
  server.applyFor(host, { type: 'startGame' });
  await screen.findByRole('heading', { level: 2 }, SOON);
  return host;
}

async function keep(times = 1) {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name: /^Keep/ }));
}
async function letGo(times = 1) {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name: /^Let go/ }));
}

/** Presses a button once it is live (Continue waits a moment after the last card). */
async function press(name: string) {
  const button = (await screen.findByRole('button', { name }, SOON)) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false), SOON);
  fireEvent.click(button);
}

/** 8 of 40, all 8, then 3 of 8, ranked as dealt. */
async function playToResult() {
  await keep(8);
  await letGo(32);
  await press('Continue');
  await press('Start round 2');
  await keep(8);
  await press('Continue');
  await press('Start round 3');
  await keep(3);
  await letGo(5);
  await press('Continue');
  await press('Put your 3 in order');
  await press('This is my order');
  await screen.findByRole('button', { name: 'Share with the group' }, SOON);
}

async function expectPlainAlert(matching?: RegExp) {
  const alert = await screen.findByRole('alert', {}, SOON);
  await waitFor(() => expect(alert.textContent?.trim()).toBeTruthy(), SOON);
  expect(alert.textContent).not.toMatch(RAW);
  if (matching) expect(alert.textContent).toMatch(matching);
  return alert;
}

async function expectNoAlert() {
  // Give every message in flight time to land.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  expect(screen.queryByRole('alert')).toBeNull();
}

describe('N1: every refusal during a session is shown in plain words, or needs no word', () => {
  const duringPlay = ['UNKNOWN_PARTICIPANT', 'CONCLUDED', 'NOT_STARTED', 'LOCKED', 'FORBIDDEN', 'INVALID_INTENT', 'INVALID_MESSAGE'];
  for (const code of duringPlay) {
    it(`a sorting report refused with ${code} tells the player within 5 s`, async () => {
      await guestInPlay();
      server.refuseNext('reportProgress', code);
      await keep();
      await expectPlainAlert();
    });
  }

  for (const code of ['KEEP_COUNT_MISMATCH', 'FINAL_ROUND_ONLY', 'UNKNOWN_CARD', 'RANK_MISMATCH', 'CONCLUDED']) {
    it(`a share refused with ${code} tells the player within 5 s and nothing waits on it`, async () => {
      await guestInPlay();
      await playToResult();
      server.refuseNext('reveal', code);
      fireEvent.click(screen.getByRole('button', { name: 'Share with the group' }));
      await expectPlainAlert();
      expect(screen.queryByText(/Sharing your cards/)).toBeNull();
    });
  }

  it('a start the server has already taken (STARTED) shows nothing: the game is under way', async () => {
    await createAsHost();
    server.joinOther('Blake');
    await screen.findByText('2 people here', undefined, SOON);
    server.refuseNext('startGame', 'STARTED', { alsoApply: true });
    fireEvent.click(screen.getByRole('button', { name: 'Start the game' }));
    await screen.findByText(/Round 1 of 3/, undefined, SOON);
    await expectNoAlert();
  });

  it('a share the server already has (ALREADY_REVEALED) shows nothing: the cards are on the wall', async () => {
    await guestInPlay();
    await playToResult();
    server.refuseNext('reveal', 'ALREADY_REVEALED', { alsoApply: true });
    fireEvent.click(screen.getByRole('button', { name: 'Share with the group' }));
    await screen.findByRole('article', { name: "Blake's final cards" }, SOON);
    await expectNoAlert();
  });
});

describe('N2: the token secret replaced mid-game', () => {
  it('on reconnect: the player is told to join again within 10 s, and joining again keeps their sort', async () => {
    await guestInPlay();
    await keep(2);
    await letGo(1);
    await waitFor(() => expect(within(main()).getByText(sortedText(3))).toBeDefined(), SOON);

    server.replaceSecret();
    server.dropAll();
    const alert = await screen.findByRole('alert', {}, { timeout: 10_000 });
    expect(alert.textContent).toMatch(/join (it |the session )?again/i);
    expect(alert.textContent).not.toMatch(RAW);
    fireEvent.click(await screen.findByRole('button', { name: /Join again/ }, SOON));
    await waitFor(() => expect(within(main()).getByText(sortedText(3))).toBeDefined(), SOON);
    await waitFor(() => expect(Object.values(server.state.participants).filter((p) => p.name === 'Blake' && p.connected)).toHaveLength(1), SOON);
  });

  it('while connected: the next refused report tells the player to join again', async () => {
    await guestInPlay();
    server.replaceSecret();
    await keep();
    await expectPlainAlert(/join (it |the session )?again/i);
    expect(within(main()).getByText(sortedText(1))).toBeDefined();
  });
});

describe('N4: everyone sees when the host is away', () => {
  it('in the lobby, within 10 s, and it clears within 5 s of the host coming back', async () => {
    const host = await joinAsGuest();
    server.disconnectOther(host);
    await screen.findByText(/host is away/i, undefined, { timeout: 10_000 });
    server.reconnectOther(host);
    await waitFor(() => expect(screen.queryByText(/host is away/i)).toBeNull(), SOON);
  });

  it('in play, and the player keeps sorting', async () => {
    const host = await guestInPlay();
    server.disconnectOther(host);
    await screen.findByText(/host is away/i, undefined, { timeout: 10_000 });
    await keep(2);
    await waitFor(() => expect(within(main()).getByText(sortedText(2))).toBeDefined(), SOON);
  });
});

describe('N5: the lobby counts only people who are connected', () => {
  it("someone who left shows as Away, isn't counted, and Start waits for 2 people who are here", async () => {
    await createAsHost();
    const blake = server.joinOther('Blake');
    await screen.findByText('2 people here', undefined, SOON);
    expect((screen.getByRole('button', { name: 'Start the game' }) as HTMLButtonElement).disabled).toBe(false);

    server.disconnectOther(blake);
    await screen.findByText('1 person here', undefined, SOON);
    const row = within(screen.getByRole('list', { name: "Who's here" })).getByText(/Blake/).closest('li')!;
    expect(row.textContent).toMatch(/Away/);
    expect((screen.getByRole('button', { name: 'Start the game' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Waiting for someone to join')).toBeDefined();
  });
});

describe('N6: a connection that goes silent without an offline event', () => {
  it('is noticed within 35 s; the app reconnects and nothing sorted meanwhile is lost', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const host = server.joinOther('Avery', { host: true });
    render(<App />);
    type('Session code', server.code);
    fireEvent.click(screen.getByRole('button', { name: 'Join', exact: true } as never));
    type('Your name', 'Blake');
    fireEvent.click(screen.getByRole('button', { name: 'Join session' }));
    await tick(100);
    server.applyFor(host, { type: 'startGame' });
    await tick(100);
    await keep(2);
    await tick(100);
    const me = Object.keys(server.state.participants).find((id) => server.state.participants[id]!.name === 'Blake')!;
    expect(server.state.participants[me]!.progress.sorted).toBe(2);

    const socketsBefore = server.sockets.length;
    for (const socket of server.open()) socket.silent = true; // asleep: no close, no offline event
    await keep(3);
    await letGo(2);
    for (let waited = 0; waited < 35_000; waited += 1_000) await tick(1_000);

    expect(server.sockets.length).toBeGreaterThan(socketsBefore);
    await tick(4_000); // the new connection's own round trip
    expect(server.state.participants[me]!.progress.sorted).toBe(7);
    expect(within(main()).getByText(sortedText(7))).toBeDefined();
  });
});

describe('N7: a bad, ended or concluded code says so in plain words within 5 s', () => {
  it('a mistyped code', async () => {
    render(<App />);
    type('Session code', 'ZZZZZ2');
    fireEvent.click(screen.getByRole('button', { name: 'Join', exact: true } as never));
    type('Your name', 'Blake');
    fireEvent.click(screen.getByRole('button', { name: 'Join session' }));
    await screen.findByText(/couldn't find a session/i, undefined, SOON);
    expect(screen.queryByText('Connecting…')).toBeNull();
  });

  it('a session that ends while the player is sorting', async () => {
    await guestInPlay();
    await keep();
    server.expire();
    await screen.findByText(/session has ended/i, undefined, SOON);
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('a concluded session, joined late', async () => {
    const host = server.joinOther('Avery', { host: true });
    server.applyFor(host, { type: 'conclude' });
    render(<App />);
    type('Session code', server.code);
    fireEvent.click(screen.getByRole('button', { name: 'Join', exact: true } as never));
    type('Your name', 'Blake');
    fireEvent.click(screen.getByRole('button', { name: 'Join session' }));
    await expectPlainAlert(/ended|concluded|finished/i);
    expect(screen.queryByText('Connecting…')).toBeNull();
  });
});

describe('N8: the room holds 12 people plus the host, and the cap is a game setting', () => {
  it('the 14th person to join is told the session is full, and nobody already in notices', async () => {
    server.joinOther('Avery', { host: true });
    for (let i = 1; i <= 12; i++) server.joinOther(`Player ${i}`);
    const versionBefore = server.state.version;
    render(<App />);
    type('Session code', server.code);
    fireEvent.click(screen.getByRole('button', { name: 'Join', exact: true } as never));
    type('Your name', 'Blake');
    fireEvent.click(screen.getByRole('button', { name: 'Join session' }));
    await expectPlainAlert(/full/i);
    expect(screen.queryByText('Connecting…')).toBeNull();
    expect(server.state.version).toBe(versionBefore);
    expect(Object.keys(server.state.participants)).toHaveLength(13);
  });

  it('a game set to 2 players plus the host turns the third player away', async () => {
    server.state = { ...server.state, config: { ...server.state.config, maxPlayers: 2 } as GameConfig };
    server.joinOther('Avery', { host: true });
    server.joinOther('Cam');
    server.joinOther('Dee');
    render(<App />);
    type('Session code', server.code);
    fireEvent.click(screen.getByRole('button', { name: 'Join', exact: true } as never));
    type('Your name', 'Blake');
    fireEvent.click(screen.getByRole('button', { name: 'Join session' }));
    await expectPlainAlert(/full/i);
  });

  it('someone already in rejoins a full session as themselves', async () => {
    const host = await joinAsGuest();
    for (let i = 1; i <= 11; i++) server.joinOther(`Player ${i}`);
    server.applyFor(host, { type: 'startGame' });
    await screen.findByRole('heading', { level: 2 }, SOON);
    await keep();
    server.dropAll();
    await waitFor(() => expect(server.open().length).toBe(1), { timeout: 10_000 });
    await keep();
    await waitFor(() => expect(within(main()).getByText(sortedText(2))).toBeDefined(), SOON);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
