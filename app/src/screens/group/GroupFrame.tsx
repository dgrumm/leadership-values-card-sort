import type { ReactNode } from 'react';
import { displayNames, type Participant } from '@values-cards/shared';
import type { ScreenProps } from '../../App';

/**
 * Everything around a group player's screen: a plain note when the connection drops (I5:
 * sorting goes on and nothing is lost), and for the facilitator only, each person's progress
 * as counts (G4). Players never see each other's progress (I3).
 */
export function GroupFrame({ children, ...props }: ScreenProps & { children: ReactNode }) {
  const { group, session, player } = props;
  const sorting = player.kind === 'inSession' && player.phase === 'active' && player.step !== 'onWall';
  return (
    <>
      {group && group.link !== 'online' ? (
        <p role="status" className="mx-auto mt-4 w-full max-w-md rounded-card border border-line bg-highlight px-4 py-3 text-ink">
          {group.link === 'offline'
            ? "You're offline. Keep sorting: it's saved on this device and goes to the group when you're back."
            : 'Reconnecting… Keep sorting: nothing you do is lost.'}
        </p>
      ) : null}
      {children}
      {group?.isFacilitator && session && sorting ? <GroupProgress session={session} me={props.me} /> : null}
    </>
  );
}

function progressText(p: Participant, shared: boolean, rounds: number): string {
  if (p.progress.done) return shared ? 'Finished and shared' : 'Finished';
  if (p.progress.total === undefined) return 'Not started yet';
  return `${p.progress.sorted} of ${p.progress.total} sorted · Round ${p.progress.round} of ${rounds}`;
}

/** The facilitator's view of the group: counts only, never cards. */
export function GroupProgress({ session, me }: { session: NonNullable<ScreenProps['session']>; me: string | null }) {
  const names = displayNames(session.participants);
  const rounds = session.config.rounds.length;
  return (
    <section aria-labelledby="group-progress" className="mx-auto flex w-full max-w-md flex-col gap-3 px-5 pb-10">
      <h2 id="group-progress" className="text-sm font-semibold text-ink-muted">
        The group
      </h2>
      <ul aria-label="Group progress" className="flex flex-col gap-2">
        {Object.entries(session.participants).map(([id, p]) => (
          <li key={id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-card border border-line bg-surface px-4 py-3 text-ink">
            <span className="font-semibold">
              {names[id]}
              {id === me ? <span className="font-normal text-ink-muted"> (you)</span> : null}
              {p.connected ? null : <span className="font-normal text-ink-muted"> · away</span>}
            </span>
            <span className="text-sm text-ink-muted">{progressText(p, Object.keys(session.reveals[id] ?? {}).length > 0, rounds)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
