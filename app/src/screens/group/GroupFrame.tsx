import type { ReactNode } from 'react';
import { displayNames, type Participant } from '@values-cards/shared';
import type { ScreenProps } from '../../App';
import { Button } from '../../components/ui';

/**
 * Everything around a group player's screen: a plain note when the connection drops (I5:
 * sorting goes on and nothing is lost), and for the facilitator only, each person's progress
 * as counts (G4). Players never see each other's progress (I3).
 */
export function GroupFrame({ children, ...props }: ScreenProps & { children: ReactNode }) {
  const { group, session, player, link, me, problem, problemActions, newRelease, unreadableSave, releaseActions } = props;
  const inGame = player.kind === 'inSession' && player.phase !== 'lobby';
  // Everyone can see when the host is away, so nobody waits without knowing why (N4).
  const host = session ? Object.entries(session.participants).find(([, p]) => p.role === 'facilitator') : undefined;
  const hostAway = !!host && host[0] !== me && !host[1].connected && player.kind === 'inSession' && player.phase !== 'concluded';
  return (
    <>
      {unreadableSave ? (
        <div role="alert" className="mx-auto mt-4 flex w-full max-w-md flex-col gap-3 rounded-card border border-line bg-highlight px-4 py-3 text-ink">
          <p>We couldn't bring back your sort from this device. We haven't changed it, in case it can be recovered. Start a new sort to carry on.</p>
          <Button onClick={releaseActions.startNewSort}>Start a new sort</Button>
        </div>
      ) : null}
      {newRelease ? (
        <div role="status" className="mx-auto mt-4 flex w-full max-w-md flex-col gap-3 rounded-card border border-line bg-highlight px-4 py-3 text-ink">
          <p>A new version of the app is ready. Reload when you're at a good moment; your sort is kept on this device.</p>
          <Button tone="quiet" className="self-start" onClick={releaseActions.reload}>
            Reload
          </Button>
        </div>
      ) : null}
      {problem ? (
        <div role="alert" className="mx-auto mt-4 flex w-full max-w-md flex-col gap-3 rounded-card border border-line bg-highlight px-4 py-3 text-ink">
          <p>{problem.message}</p>
          {problem.rejoin ? (
            <Button onClick={problemActions.joinAgain}>Join again</Button>
          ) : (
            <Button tone="quiet" className="self-start" onClick={problemActions.dismiss}>
              Dismiss
            </Button>
          )}
        </div>
      ) : null}
      {hostAway ? (
        <p role="status" className="mx-auto mt-4 w-full max-w-md rounded-card border border-line bg-highlight px-4 py-3 text-ink">
          {inGame ? 'The host is away. Keep sorting: what you do still reaches the group.' : 'The host is away. The game starts once they are back.'}
        </p>
      ) : null}
      {link !== 'online' ? (
        <p role="status" className="mx-auto mt-4 w-full max-w-md rounded-card border border-line bg-highlight px-4 py-3 text-ink">
          {link === 'offline'
            ? "You're offline. Anything you sort is saved on this device and goes to the group when you're back."
            : 'Reconnecting… You may be offline. Anything you sort is saved and nothing is lost.'}
        </p>
      ) : null}
      {children}
      {group?.isFacilitator && session && inGame ? <GroupProgress session={session} me={props.me} /> : null}
    </>
  );
}

function progressText(p: Participant, shared: boolean): string {
  if (p.progress.done) return shared ? 'Finished and shared' : 'Finished';
  if (p.progress.total === undefined) return 'Not started yet';
  return `${p.progress.sorted} of ${p.progress.total} sorted · round ${p.progress.round}`;
}

/**
 * The facilitator's view of the group: counts only, never cards. The facilitator's own sort
 * is already on their screen, so their row is left out.
 */
export function GroupProgress({ session, me }: { session: NonNullable<ScreenProps['session']>; me: string | null }) {
  const names = displayNames(session.participants);
  const others = Object.entries(session.participants).filter(([id]) => id !== me);
  return (
    <aside aria-labelledby="group-progress" className="mx-auto flex w-full max-w-md flex-col gap-3 px-5 pb-10">
      <h2 id="group-progress" className="text-sm font-semibold text-ink-muted">
        The group
      </h2>
      <ul aria-label="Group progress" className="flex flex-col gap-2">
        {others.length === 0 ? <li className="text-ink-muted">Nobody else has joined yet.</li> : null}
        {others.map(([id, p]) => (
          <li key={id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-card border border-line bg-surface px-4 py-3 text-ink">
            <span className="font-semibold">
              {names[id]}
              {p.connected ? null : <span className="font-normal text-ink-muted"> · away</span>}
            </span>
            <span className="text-sm text-ink-muted">{progressText(p, Object.keys(session.reveals[id] ?? {}).length > 0)}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
