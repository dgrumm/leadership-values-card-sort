import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { finishBlocker, type Card } from '@values-cards/shared';
import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';
import { GameHeader, Reason, keptLabel } from '../../components/GameHeader';
import { ValueCard } from '../../components/ValueCard';
import { useMotionSafe } from '../../theme/motion';

const SWIPE = 90;
/** After the last card, input is ignored this long so a double tap can't finish the round by accident. */
const SETTLE_MS = 400;

/** The round screen: one card at a time, keep it or let it go, undo in one tap (I5). */
export function SoloRound({ solo }: ScreenProps) {
  const { game, cards, act, leave } = solo!;
  const motionSafe = useMotionSafe();
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], motionSafe ? [-8, 8] : [0, 0]);
  const continueRef = useRef<HTMLButtonElement>(null);

  const total = game.queue.length + game.kept.length + game.cut.length;
  const sorted = total - game.queue.length;
  const top = game.queue[0];
  const card: Card | undefined = top === undefined ? undefined : cards[top];
  const last = game.history[game.history.length - 1];
  const lastText = last ? `${last.kind === 'keep' ? 'Kept' : 'Let go of'} ${cards[last.card]!.value}` : null;
  const blocker = finishBlocker(game);
  const roundDone = top === undefined;
  const nextName = card?.value;
  const [armed, setArmed] = useState(false);
  const settling = roundDone && !armed;

  // Arrow keys sort, U or Ctrl/Cmd+Z undoes (S2, S6).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (event.repeat || event.altKey || event.shiftKey) return;
      const undoKey = ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') || (!event.metaKey && !event.ctrlKey && (event.key === 'u' || event.key === 'U'));
      if ((event.metaKey || event.ctrlKey) && !undoKey) return;
      if (event.key === 'ArrowRight') act({ type: 'keep' });
      else if (event.key === 'ArrowLeft') act({ type: 'cut' });
      else if (undoKey) act({ type: 'undo' });
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act]);

  // When the last card is sorted, put focus on Continue so a keyboard player can go on (S6).
  // A short pause first, so a second tap meant for the last card doesn't finish the round.
  useEffect(() => {
    if (!roundDone) {
      setArmed(false);
      return;
    }
    const timer = setTimeout(() => setArmed(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [roundDone]);

  // Once Continue is live, put focus on it so a keyboard player can go on (S6).
  useEffect(() => {
    if (roundDone && !settling) continueRef.current?.focus();
  }, [roundDone, settling]);

  // Swipe: plain pointer events, the same in Chrome and Safari, by mouse, pen or finger (S2).
  const dragStart = useRef<{ id: number; x: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  function settle() {
    // Back to the middle: a slide when motion is allowed, at once when it isn't (Q2). The
    // reduced case also clears the transform on the spot, since a motion value only draws on
    // the next frame, and reads the setting fresh in case it changed mid-game.
    const reduced = !motionSafe || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    if (!reduced) {
      animate(x, 0, { type: 'spring', stiffness: 500, damping: 35 });
      return;
    }
    x.jump(0);
    if (cardRef.current) cardRef.current.style.transform = 'none';
  }
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragStart.current = { id: event.pointerId, x: event.clientX };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = dragStart.current;
    if (!start || start.id !== event.pointerId) return;
    // With reduced motion the card stays put while dragged (Q2): a swipe still counts on release,
    // and nothing has to slide or snap back. Read fresh, in case the setting changed mid-game.
    const reduced = !motionSafe || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    if (!reduced) x.set(event.clientX - start.x);
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = dragStart.current;
    if (!start || start.id !== event.pointerId) return;
    dragStart.current = null;
    const dx = event.clientX - start.x;
    if (dx > SWIPE || dx < -SWIPE) {
      x.jump(0); // the next card starts in the middle
      act({ type: dx > 0 ? 'keep' : 'cut' });
    } else settle();
  }
  function onPointerCancel() {
    dragStart.current = null;
    settle();
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-5 pt-6 pb-8">
      <GameHeader game={game} onLeave={leave} asHeading />
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-ink-muted">
            {sorted} of {total} sorted
          </span>
          <span aria-live="polite" className="text-ink">
            {lastText ?? ''}
            {lastText && nextName ? <span className="sr-only">. Next card: {nextName}</span> : null}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-highlight" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={sorted} aria-label="Cards sorted">
          <div className="h-full rounded-full bg-accent" style={{ width: `${total ? (sorted / total) * 100 : 0}%` }} />
        </div>
      </div>

      {card ? (
        <motion.div
          key={top}
          ref={cardRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          style={{ x, rotate, touchAction: 'pan-y' }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.08 }}
          className="cursor-grab select-none active:cursor-grabbing"
          id="current-card"
        >
          <ValueCard card={card} />
        </motion.div>
      ) : (
        <section aria-labelledby="round-done" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-6">
          <h2 id="round-done" className="font-display text-3xl text-ink">
            That's every card in this round
          </h2>
          <p className="text-ink-muted">{keptLabel(game)}.</p>
        </section>
      )}

      {card ? (
        <div className="grid grid-cols-2 gap-3">
          <Button tone="quiet" aria-describedby="current-card" onClick={() => act({ type: 'cut' })} className="active:brightness-125">
            <span aria-hidden="true">←</span> Let go
          </Button>
          <Button tone="keep" aria-describedby="current-card" onClick={() => act({ type: 'keep' })} className="active:brightness-90">
            Keep <span aria-hidden="true">→</span>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Button ref={continueRef} disabled={blocker !== null || settling} aria-describedby={blocker ? 'continue-reason' : undefined} onClick={() => act({ type: 'finishRound' })}>
            Continue
          </Button>
          <Reason id="continue-reason">{blocker}</Reason>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Button tone="quiet" disabled={!last} aria-describedby={last ? undefined : 'undo-reason'} onClick={() => act({ type: 'undo' })}>
          <span aria-hidden="true">↶</span> {last ? `Undo: ${last.kind === 'keep' ? 'keep' : 'let go'}` : 'Undo'}
        </Button>
        <Reason id="undo-reason">{last ? null : 'Nothing to undo yet'}</Reason>
      </div>

      {card ? <p className="text-center text-sm text-ink-muted">Swipe, tap, or use the arrow keys. Press U to undo.</p> : null}
    </main>
  );
}
