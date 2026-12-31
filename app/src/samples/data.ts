import type { Card, Deck } from '@values-cards/shared';
import leadershipForty from '@values-cards/decks/decks/leadership-40.json';
import type { WallViewProps } from '../components/WallView';
import type { SortViewProps } from '../components/SortView';

/** Real deck text from the classic Leadership 40 deck; the people and summaries are examples. */
const deck = leadershipForty as Deck;
const byValue = (value: string): Card => {
  const card = deck.cards.find((c) => c.value === value);
  if (!card) throw new Error(`no card ${value}`);
  return card;
};

export const SORT_SAMPLE: SortViewProps = {
  roundLabel: 'Round 1 of 3 · Open triage',
  position: 12,
  total: 40,
  kept: 5,
  card: byValue('Courage'),
};

export const WALL_SAMPLE: WallViewProps = {
  title: 'Leadership Values',
  sharedCount: 6,
  groupSize: 8,
  plaques: [
    { name: 'Maya', hue: 12, cards: ['Integrity', 'Family', 'Growth'].map(byValue), summary: 'Maya chose values she can live by every day: being the same person everywhere, the people closest to her, and becoming more than she is now. Letting go of Achievement was the hardest call.' },
    { name: 'Jordan', hue: 210, cards: ['Courage', 'Independence', 'Creativity'].map(byValue), summary: 'Jordan wants room to try things nobody has tried yet, and the nerve to own the result. Structure was the first card to go, and that says a lot about where Jordan does their best work.' },
    { name: 'Priya', hue: 150, cards: ['Empathy', 'Trust', 'Teamwork'].map(byValue), summary: 'Every one of Priya’s cards is about other people. Priya leads by understanding first and earning trust slowly, and would rather win as a group than alone.' },
    { name: 'Sam', hue: 45, cards: ['Balance', 'Family', 'Fitness'].map(byValue), summary: 'Sam is protecting a whole life, not just a career. Keeping Balance over Achievement was a quiet decision about what success will mean from here on.' },
    { name: 'Diego', hue: 280, cards: ['Wisdom', 'Honesty', 'Legacy'].map(byValue), summary: 'Diego is thinking in decades. Good judgement, plain truth and what is left behind for others point to someone who wants to be the steady voice in the room.' },
    { name: 'Lena', hue: 330, cards: ['Resilience', 'Faith', 'Service'].map(byValue), summary: 'Lena’s cards come from experience: getting back up, believing in something larger, and giving back. Resilience came first, and Lena said it was earned rather than chosen.' },
  ],
};
