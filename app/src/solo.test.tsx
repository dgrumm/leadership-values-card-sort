/**
 * Slice 1 in the browser model (jsdom): a whole solo game by keyboard only (S6), one-tap undo
 * (I5), a reason beside every blocked control (I4), where-am-I on every screen (I3), and a
 * reload resuming the exact state (S5). The real-browser versions are the journeys in
 * e2e/journeys/solo-*.spec.ts.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
});
afterEach(cleanup);

const press = (key: string) => act(() => void fireEvent.keyDown(window, { key }));
const currentCard = () => screen.getByRole('heading', { level: 2 }).textContent;

function startSolo() {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Sort on your own' }));
}

describe('solo game', () => {
  it('shows the first card one tap from the landing page, with the round and the kept count (S1, I3)', () => {
    startSolo();
    expect(screen.getByText(/Round 1 of 3/)).toBeDefined();
    expect(screen.getByText('Kept 0, keep as many as you like. Next round narrows to 8')).toBeDefined();
    expect(screen.getByText('0 of 40 sorted')).toBeDefined();
    expect(currentCard()).toBeTruthy();
    expect(location.pathname).toBe('/solo');
  });

  it('keeps by the right arrow and the Keep button, lets go by the left arrow and the Let go button (S2)', () => {
    startSolo();
    press('ArrowRight');
    fireEvent.click(screen.getByRole('button', { name: /Keep/ }));
    press('ArrowLeft');
    fireEvent.click(screen.getByRole('button', { name: /Let go/ }));
    expect(screen.getByText('4 of 40 sorted')).toBeDefined();
    expect(screen.getByText('Kept 2, keep as many as you like. Next round narrows to 8')).toBeDefined();
  });

  it('undoes a mis-tap in one tap and brings the same card back (I5)', () => {
    startSolo();
    const undo = () => screen.getByRole('button', { name: /Undo/ });
    expect((undo() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Nothing to undo yet')).toBeDefined();
    const first = currentCard();
    fireEvent.click(screen.getByRole('button', { name: /Keep/ }));
    expect(currentCard()).not.toBe(first);
    expect(screen.getByText(`Kept ${first}`)).toBeDefined(); // visible response to the tap (I2)
    fireEvent.click(undo());
    expect(currentCard()).toBe(first);
    expect(screen.getByText('Kept 0, keep as many as you like. Next round narrows to 8')).toBeDefined();
    press('ArrowLeft');
    press('u');
    expect(currentCard()).toBe(first);
  });

  it('a reload mid-round resumes the exact card and counts (S5)', () => {
    startSolo();
    press('ArrowRight');
    press('ArrowLeft');
    press('ArrowRight');
    const card = currentCard();
    cleanup();
    render(<App />); // same address (/solo), same device storage
    expect(currentCard()).toBe(card);
    expect(screen.getByText('3 of 40 sorted')).toBeDefined();
    expect(screen.getByText('Kept 2, keep as many as you like. Next round narrows to 8')).toBeDefined();
  });

  it('leaving keeps the game, and the landing page offers to continue it', () => {
    startSolo();
    press('ArrowRight');
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(screen.getByText("You're on round 1 of 3.", { exact: false })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Continue your sort' }));
    expect(screen.getByText('1 of 40 sorted')).toBeDefined();
  });

  it('plays a whole classic game by keyboard only, through trim, reflection and ranking (S3, S4, S6, I3, I4)', { timeout: 15_000 }, async () => {
    const user = userEvent.setup();
    startSolo();

    // Round 1: keep 12, let go of 28.
    for (let i = 0; i < 40; i++) press(i < 12 ? 'ArrowRight' : 'ArrowLeft');
    expect(screen.getByText("That's every card in this round")).toBeDefined();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Continue' })), { timeout: 3000 });
    await user.keyboard('{Enter}');

    // Reflection 1, private.
    expect(screen.getByText('Which card was hardest to let go?')).toBeDefined();
    expect(screen.getByText('Optional. Only you see this, and it stays on this device.')).toBeDefined();
    await user.click(screen.getByRole('textbox'));
    await user.keyboard('Family was hard');
    await user.tab();
    await user.keyboard('{Enter}');

    // Round 2 (Top 8): keep all 12, which is more than 8, so trim opens.
    expect(screen.getByText(/Round 2 of 3/)).toBeDefined();
    expect(screen.getByText('Kept 0 of 8')).toBeDefined();
    for (let i = 0; i < 12; i++) press('ArrowRight');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Continue' })), { timeout: 3000 });
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Narrow it down' })).toBeDefined();
    const trimContinue = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    expect(trimContinue.disabled).toBe(true);
    expect(screen.getByText('Let go of 4 more to continue')).toBeDefined();
    const kept = within(screen.getByRole('list', { name: 'Cards you kept' }));
    for (let i = 0; i < 4; i++) {
      kept.getAllByRole('button', { name: /^Let go of / })[0]!.focus();
      await user.keyboard('{Enter}');
    }
    expect(screen.getByText('Kept 8 of 8')).toBeDefined();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false);
    screen.getByRole('button', { name: 'Continue' }).focus();
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Start round 3' }).focus();
    await user.keyboard('{Enter}');

    // Round 3 (Top 3): keep 3 of 8, no trim.
    expect(screen.getByText(/Round 3 of 3/)).toBeDefined();
    for (let i = 0; i < 8; i++) press(i < 3 ? 'ArrowRight' : 'ArrowLeft');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Continue' })), { timeout: 3000 });
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Put your 3 in order' }).focus();
    await user.keyboard('{Enter}');

    // Rank: move the third card to the top with the keyboard.
    const ranking = within(screen.getByRole('list', { name: 'Your ranking' }));
    const names = () => ranking.getAllByRole('button', { name: /, number \d/ }).map((b) => b.getAttribute('aria-label')!.split(',')[0]);
    const before = names();
    expect(before).toHaveLength(3);
    ranking.getByRole('button', { name: `Move ${before[2]} up` }).focus();
    await user.keyboard('{Enter}');
    ranking.getByRole('button', { name: `Move ${before[2]} up` }).focus();
    await user.keyboard('{Enter}');
    expect(names()).toEqual([before[2], before[0], before[1]]);

    // And with Space and the arrow keys on a card (S4): pick up the second, move it down, drop it.
    ranking.getByRole('button', { name: `${before[0]}, number 2` }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowDown}');
    await user.keyboard(' ');
    expect(names()).toEqual([before[2], before[1], before[0]]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${before[0]}, number 3`);
    ranking.getByRole('button', { name: `${before[0]}, number 3` }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowUp}');
    await user.keyboard(' ');
    screen.getByRole('button', { name: 'This is my order' }).focus();
    await user.keyboard('{Enter}');

    // Result: the order carries over, and so does the private note.
    const result = within(screen.getByRole('list', { name: 'Your values, in order' }));
    expect(result.getAllByRole('listitem').map((li) => li.textContent)).toEqual(before.length ? [before[2], before[0], before[1]].map((n) => expect.stringContaining(n!)) : []);
    expect(screen.getByText('Family was hard')).toBeDefined();
  });

  it('round 1 ends with nothing kept: Continue is blocked with the reason beside it (I4)', () => {
    startSolo();
    for (let i = 0; i < 40; i++) press('ArrowLeft');
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Keep at least 1 card to continue/)).toBeDefined();
    press('u');
    expect(screen.getByText('39 of 40 sorted')).toBeDefined();
  });
});

describe('mis-taps (I5)', () => {
  it('a double tap on the last card cannot finish the round, and undo still works there', () => {
    startSolo();
    for (let i = 0; i < 39; i++) press('ArrowRight');
    fireEvent.click(screen.getByRole('button', { name: /Keep/ }));
    const cont = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    expect(cont.disabled).toBe(true); // the second tap of a double tap lands here and does nothing
    fireEvent.click(cont);
    expect(screen.getByText("That's every card in this round")).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(screen.getByText('39 of 40 sorted')).toBeDefined();
  });

  it('holding an arrow key sorts one card, not many', () => {
    startSolo();
    act(() => void fireEvent.keyDown(window, { key: 'ArrowRight' }));
    for (let i = 0; i < 5; i++) act(() => void fireEvent.keyDown(window, { key: 'ArrowRight', repeat: true }));
    act(() => void fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true }));
    expect(screen.getByText('1 of 40 sorted')).toBeDefined();
  });

  it('starting a new sort from the landing page asks first', () => {
    startSolo();
    press('ArrowRight');
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start a new one instead' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep my sort' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue your sort' }));
    expect(screen.getByText('1 of 40 sorted')).toBeDefined();
  });

  it('a screen reader hears the next card after each decision', () => {
    startSolo();
    press('ArrowRight');
    expect(screen.getByText(`. Next card: ${currentCard()}`, { exact: false })).toBeDefined();
  });
});

describe('landing and naming (I4)', () => {
  it('a disabled Join says why beside it', () => {
    render(<App />);
    expect((screen.getByRole('button', { name: 'Join' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Enter the 6-character code you were given')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Session code'), { target: { value: 'ABC234' } });
    expect(screen.queryByText('Enter the 6-character code you were given')).toBeNull();
  });

  it('a disabled Create session says why beside it', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Start a group session' }));
    expect(screen.getByText('Type your name to continue')).toBeDefined();
  });
});
