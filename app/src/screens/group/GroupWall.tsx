import { displayNames, type Card } from '@values-cards/shared';
import type { ScreenProps } from '../../App';
import { Plaque } from '../../components/Plaque';
import { Button } from '../../components/ui';
import { useFocusOnMount } from '../../components/GameHeader';

/**
 * The wall: everyone who chose to share their final cards, in their order (G6). Your own
 * choice can change here: stop sharing takes your plaque off every wall, share again puts it
 * back (G7).
 */
export function GroupWall({ session, me, group, solo, actions }: ScreenProps) {
  const titleRef = useFocusOnMount<HTMLHeadingElement>();
  if (!session) return <main className="p-10 text-ink-muted">Connecting…</main>;
  const names = displayNames(session.participants);
  const last = session.config.rounds.length;
  const deck: readonly Card[] = session.config.deck.cards;
  const shared = Object.entries(session.reveals)
    .map(([id, byRound]) => ({ id, snap: byRound[last] }))
    .filter((r): r is { id: string; snap: NonNullable<typeof r.snap> } => !!r.snap && !!session.participants[r.id])
    .sort((a, b) => a.snap.revealedAt - b.snap.revealedAt);
  const mineShared = me !== null && shared.some((r) => r.id === me);
  // This device knows best whether its own sort is done, even before the server has heard.
  const done = solo?.game.step === 'done';
  const groupSize = Object.keys(session.participants).length;
  const mine = solo ? solo.game.ranking.map((i) => deck[i]!).filter(Boolean) : [];
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-8 px-5 py-8 md:px-10 md:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <div className="flex flex-col gap-2">
          <h1 ref={titleRef} tabIndex={-1} className="text-sm font-semibold tracking-widest text-ink-muted uppercase">
            Final cards
          </h1>
          <p className="font-display text-4xl font-(--font-weight-display) text-ink">{session.config.title}</p>
        </div>
        <p className="text-lg text-ink-muted">
          {shared.length} of {groupSize} have shared
        </p>
      </header>
      {group && done ? (
        <section className="flex flex-col gap-3">
          {/* The text follows this player's own choice at once (I2); the plaque follows the server. */}
          {group.share === 'shared' ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" className="text-ink">
                {mineShared ? 'Your cards are on the wall.' : 'Sharing your cards…'}
              </p>
              <Button tone="quiet" onClick={group.stopSharing}>
                Stop sharing
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" className="text-ink">
                {mineShared ? 'Taking your cards off the wall…' : 'Your cards are private. Only you can see them.'}
              </p>
              <Button onClick={group.shareResult}>{group.share === 'unshared' ? 'Share again' : 'Share mine'}</Button>
            </div>
          )}
          {group.shareError ? (
            <p role="alert" className="rounded-card border border-line bg-highlight p-4 text-ink">
              We couldn't share your cards, so they're still private. Try Share mine again; if it fails again, tell the host.
            </p>
          ) : null}
          {!mineShared && mine.length > 0 ? (
            <Plaque label="Your final cards, private" name="Yours, only on this device" hue={me ? session.participants[me]!.avatarHue : 0} cards={mine} summary="" />
          ) : null}
        </section>
      ) : null}
      {shared.length === 0 ? (
        <p className="rounded-card bg-highlight p-4 text-ink">Nobody has shared yet. Shared cards show up here as people choose to share them.</p>
      ) : (
        <section aria-label="Shared final cards" className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {shared.map(({ id, snap }) => (
            <Plaque
              key={id}
              label={`${names[id]}'s final cards`}
              name={`${names[id]}${id === me ? ' (you)' : ''}`}
              hue={session.participants[id]!.avatarHue}
              cards={snap.cards.map((i) => deck[i]!).filter(Boolean)}
              summary=""
              spotlit={session.spotlight === id}
            />
          ))}
        </section>
      )}
      <div>
        <Button tone="quiet" onClick={actions.leave}>
          Leave the session
        </Button>
      </div>
    </main>
  );
}

