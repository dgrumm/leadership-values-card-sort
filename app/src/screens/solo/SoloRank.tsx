import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Card } from '@values-cards/shared';
import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';
import { GameHeader, useFocusOnMount } from '../../components/GameHeader';

const INSTRUCTIONS_ID = 'rank-instructions';

interface RowProps {
  index: number;
  position: number;
  count: number;
  card: Card;
  picked: boolean;
  onMove(from: number, to: number): void;
  onKeyDown(event: KeyboardEvent<HTMLButtonElement>, position: number): void;
}

function RankRow({ index, position, count, card, picked, onMove, onKeyDown }: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(index) });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-3 rounded-card border bg-surface p-2 ${picked ? 'border-focus' : 'border-line'} ${isDragging ? 'shadow-card' : ''}`}
    >
      <span aria-hidden="true" className="w-6 text-center font-display text-2xl text-accent">
        {position + 1}
      </span>
      <div className="flex flex-1 flex-col">
        {/* The handle: drag it, or press Space to pick it up and the arrow keys to move it (S4). */}
        <button
          type="button"
          data-card={index}
          className="flex min-h-11 cursor-grab touch-none items-center rounded-control px-2 text-left font-semibold text-ink select-none active:cursor-grabbing"
          {...attributes}
          {...listeners}
          aria-roledescription="movable card"
          aria-describedby={INSTRUCTIONS_ID}
          aria-pressed={picked}
          aria-label={`${card.value}, number ${position + 1}`}
          onKeyDown={(event) => onKeyDown(event, position)}
        >
          {card.value}
        </button>
        <span className="px-2 pb-1 text-sm text-ink-muted">{card.description}</span>
      </div>
      <div className="flex flex-col gap-1">
        <Button tone="quiet" className={`min-h-11 min-w-11 px-3 text-sm ${position === 0 ? 'invisible' : ''}`} aria-label={`Move ${card.value} up`} onClick={() => onMove(position, position - 1)}>
          <span aria-hidden="true">↑</span>
        </Button>
        <Button tone="quiet" className={`min-h-11 min-w-11 px-3 text-sm ${position === count - 1 ? 'invisible' : ''}`} aria-label={`Move ${card.value} down`} onClick={() => onMove(position, position + 1)}>
          <span aria-hidden="true">↓</span>
        </Button>
      </div>
    </li>
  );
}

/** Ranking the final cards, by drag, by keyboard, or with the up and down buttons (S4). */
export function SoloRank({ solo }: ScreenProps) {
  const { game, cards, act, leave } = solo!;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const ids = game.ranking.map(String);
  const titleRef = useFocusOnMount<HTMLHeadingElement>();
  const [picked, setPicked] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const name = (id: string | number) => cards[Number(id)]!.value;

  // Keep focus on the card that moved (its arrow may have just been hidden at the top or bottom).
  const pendingFocus = useRef<number | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= game.ranking.length) return;
    pendingFocus.current = game.ranking[from] ?? null;
    act({ type: 'rankMove', from, to });
    setSaid(`${name(game.ranking[from]!)} is now number ${to + 1}.`);
  };
  useEffect(() => {
    const card = pendingFocus.current;
    if (card === null) return;
    pendingFocus.current = null;
    // The pressed arrow keeps focus as its row moves, unless it was just hidden at the top or bottom.
    const active = document.activeElement;
    if (!active || active === document.body || active.classList.contains('invisible')) {
      document.querySelector<HTMLButtonElement>(`[data-card="${card}"]`)?.focus();
    }
  }, [game.ranking]);

  // Keyboard moving, handled here rather than by the drag library, so every key press lands at
  // once and in order: Space or Enter picks up and drops, the up and down arrows move, Escape drops.
  function onHandleKey(event: KeyboardEvent<HTMLButtonElement>, position: number) {
    const card = game.ranking[position]!;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (picked === card) {
        setPicked(null);
        setSaid(`Dropped ${name(card)} at number ${position + 1}.`);
      } else {
        setPicked(card);
        setSaid(`Picked up ${name(card)}. Use the up and down arrows to move it, then Space to drop it.`);
      }
    } else if (picked === card && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      move(position, position + (event.key === 'ArrowUp' ? -1 : 1));
    } else if (picked === card && event.key === 'Escape') {
      event.preventDefault();
      setPicked(null);
      setSaid(`Dropped ${name(card)} at number ${position + 1}.`);
    }
  }

  function onDragEnd(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return;
    move(ids.indexOf(String(event.active.id)), ids.indexOf(String(event.over.id)));
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 pt-6 pb-8">
      <GameHeader game={game} onLeave={leave} status={`Kept ${game.ranking.length} of ${game.ranking.length}. Now put them in order`} />
      <header className="flex flex-col gap-2">
        <h1 ref={titleRef} tabIndex={-1} className="font-display text-4xl leading-tight text-ink">
          Which matters most?
        </h1>
        <p id={INSTRUCTIONS_ID} className="text-lg text-ink-muted">
          Put the one that matters most at the top. Drag a card, use the arrows, or press Space on a card and move it with the arrow keys.
        </p>
      </header>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
            onDragOver: ({ active, over }) => (over ? `${name(active.id)} is over number ${ids.indexOf(String(over.id)) + 1}.` : `${name(active.id)} is not over a place.`),
            onDragEnd: ({ active, over }) => (over ? `Dropped ${name(active.id)} at number ${ids.indexOf(String(over.id)) + 1}.` : `Dropped ${name(active.id)}.`),
            onDragCancel: ({ active }) => `Put ${name(active.id)} back where it was.`,
          },
        }}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol aria-label="Your ranking" className="flex flex-col gap-2">
            {game.ranking.map((index, position) => (
              <RankRow key={index} index={index} position={position} count={game.ranking.length} card={cards[index]!} picked={picked === index} onMove={move} onKeyDown={onHandleKey} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <Button onClick={() => act({ type: 'finishRank' })}>This is my order</Button>
    </main>
  );
}
