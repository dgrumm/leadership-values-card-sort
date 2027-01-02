/**
 * Slice 2c checks N11 and N12 (after a release), in the browser model (jsdom), against the
 * stand-in server in fake-session.ts.
 *
 * Locked with the slice 2c checks: changing it needs the owner's approval.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { FakeSessionServer } from './fake-session';

vi.setConfig({ testTimeout: 30_000 });

const SOON = { timeout: 5_000 };
const RAW = /[A-Z]{2,}_[A-Z]{2,}|[{}]/;
const main = () => screen.getByRole('main');
const sortedText = (n: number) => `${n} of 40 sorted`;

/**
 * A sort saved by the release of Jan 1, 2027, exactly as that release wrote it: round 1, three
 * cards sorted (two kept, one let go). Every later release must still bring it back (N11).
 */
const SAVED_JAN_1_2027 = {"game":{"version":1,"seed":"11111111-1111-4111-8111-111111111111","deckSize":40,"rounds":[{"name":"Open triage","keep":"any","rank":false},{"name":"Top 8","keep":8,"rank":false},{"name":"Top 3","keep":3,"rank":true}],"round":1,"step":"sorting","queue":[23,14,29,33,16,10,25,34,28,0,11,6,30,3,32,4,22,39,1,13,37,27,18,17,15,12,9,2,35,38,20,21,26,19,7,31,24],"kept":[5,8],"cut":[36],"history":[{"kind":"keep","card":5},{"kind":"cut","card":36},{"kind":"keep","card":8}],"trimmed":[],"notes":{},"ranking":[]},"seq":3,"share":null};

let server: FakeSessionServer;
let uninstall: () => void;

beforeEach(() => {
  localStorage.clear();
  server = new FakeSessionServer();
  uninstall = server.install();
});
afterEach(() => {
  cleanup();
  uninstall();
});

/** This device already joined the game as Blake, and the game is under way. */
function alreadyInGame(saved: unknown) {
  const host = server.joinOther('Avery', { host: true });
  const blake = server.joinOther('Blake');
  server.applyFor(host, { type: 'startGame' });
  server.disconnectOther(blake);
  const key = `vc:group:${server.code}`;
  localStorage.setItem(`vc:creds:${server.code}`, JSON.stringify({ participantId: blake, participantToken: `${blake}.one` }));
  localStorage.setItem(key, typeof saved === 'string' ? saved : JSON.stringify(saved));
  history.replaceState(null, '', `/s/${server.code}`);
  return { key };
}

describe('N11: a saved sort is never replaced without a word', () => {
  it('a sort saved by the Jan 1, 2027 release resumes exactly', async () => {
    alreadyInGame(SAVED_JAN_1_2027);
    render(<App />);
    await waitFor(() => expect(within(main()).getByText(sortedText(3))).toBeDefined(), SOON);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a save this release cannot read: the player is told, the save is kept until they choose, and they can start again', async () => {
    const damaged = JSON.stringify({ game: { version: 1, deckSize: 40, queue: 'not a list' }, seq: 3, share: null });
    const { key } = alreadyInGame(damaged);
    render(<App />);
    const alert = await screen.findByRole('alert', {}, SOON);
    expect(alert.textContent).toMatch(/couldn't (bring back|restore) your sort/i);
    expect(alert.textContent).not.toMatch(RAW);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(localStorage.getItem(key)).toBe(damaged);
    expect(screen.queryByText(sortedText(0))).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Start a new sort' }));
    await waitFor(() => expect(within(main()).getByText(sortedText(0))).toBeDefined(), SOON);
    await waitFor(() => expect(localStorage.getItem(key)).not.toBe(damaged), SOON);
  });
});

describe('N12: a page still running an older release says so', () => {
  it('when the server comes back running a new release, the page offers a reload within 5 s, and sorting goes on meanwhile', async () => {
    alreadyInGame(SAVED_JAN_1_2027);
    render(<App />);
    await waitFor(() => expect(within(main()).getByText(sortedText(3))).toBeDefined(), SOON);

    server.build = 'a-release-this-page-does-not-run';
    server.dropAll(); // a deploy restarts the server; the page reconnects to the new one
    await screen.findByText(/new version/i, undefined, SOON);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /^Keep/ }));
    await waitFor(() => expect(within(main()).getByText(sortedText(4))).toBeDefined(), SOON);
  });

  it('a server that names no release (an older one) changes nothing on screen', async () => {
    alreadyInGame(SAVED_JAN_1_2027);
    render(<App />);
    await waitFor(() => expect(within(main()).getByText(sortedText(3))).toBeDefined(), SOON);
    server.dropAll();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    });
    expect(screen.queryByText(/new version/i)).toBeNull();
  });
});
