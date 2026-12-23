import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef } from 'react';
import type { Card } from '@values-cards/shared';
import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';
import { GameHeader, useFocusOnMount } from '../../components/GameHeader';

interface RowProps {
  index: number;
  position: number;
  count: number;
  card: Card;
  onMove(from: number, to: number): void;
}

function RankRow({ index, position, count, card, onMove }: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(index) });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-2 rounded-card border border-line bg-surface p-2 ${isDragging ? 'shadow-card' : ''}`}
    >
      <button
        type="button"
        data-card={index}
        className="flex min-h-12 flex-1 cursor-grab touch-none items-center gap-3 rounded-control px-3 text-left active:cursor-grabbing"
        aria-label={`${card.value}, number ${position + 1}. Drag to reorder, or press Space then the arrow keys`}
        {...attributes}
        {...listeners}
      >
        <span aria-hidden="true" className="font-display text-2xl text-accent">
          {position + 1}
        </span>
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{card.value}</span>
          <span className="text-sm text-ink-muted">{card.description}</span>
        </span>
      </button>
      <div className="flex flex-col gap-1">
        <Button tone="quiet" className={`min-h-11 min-w-11 px-3 text-sm ${position === 0 ? 'invisible' : ''}`} aria-label={`Move ${card.value} up`} onClick={() => onMove(position, position - 1)}>
          ↑
        </Button>
        <Button tone="quiet" className={`min-h-11 min-w-11 px-3 text-sm ${position === count - 1 ? 'invisible' : ''}`} aria-label={`Move ${card.value} down`} onClick={() => onMove(position, position + 1)}>
          ↓
        </Button>
      </div>
    </li>
  );
}

/** Ranking the final cards, by drag, by keyboard, or with the up and down buttons (S4). */
export function SoloRank({ solo }: ScreenProps) {
  const { game, cards, act, leave } = solo!;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const ids = game.ranking.map(String);
  const titleRef = useFocusOnMount<HTMLHeadingElement>();
  const name = (id: string | number) => cards[Number(id)]!.value;
  // Keep focus on the card that moved (its arrow may have just been hidden at the top or bottom).
  const pendingFocus = useRef<number | null>(null);
  const move = (from: number, to: number) => {
    pendingFocus.current = game.ranking[from] ?? null;
    act({ type: 'rankMove', from, to });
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
  const announcements = {
    onDragStart: ({ active }: { active: { id: string | number } }) => `Picked up ${name(active.id)}.`,
    onDragOver: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) =>
      over ? `${name(active.id)} is now at number ${ids.indexOf(String(over.id)) + 1}.` : `${name(active.id)} is not over a place.`,
    onDragEnd: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) =>
      over ? `Dropped ${name(active.id)} at number ${ids.indexOf(String(over.id)) + 1}.` : `Dropped ${name(active.id)}.`,
    onDragCancel: ({ active }: { active: { id: string | number } }) => `Put ${name(active.id)} back where it was.`,
  };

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
        <p className="text-lg text-ink-muted">Put the one that matters most at the top. Drag a card, or use the arrows.</p>
      </header>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={{ announcements, screenReaderInstructions: { draggable: 'Press Space to pick up a card, the up and down arrows to move it, and Space again to drop it.' } }}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol aria-label="Your ranking" className="flex flex-col gap-2">
            {game.ranking.map((index, position) => (
              <RankRow key={index} index={index} position={position} count={game.ranking.length} card={cards[index]!} onMove={move} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <Button onClick={() => act({ type: 'finishRank' })}>This is my order</Button>
    </main>
  );
}
