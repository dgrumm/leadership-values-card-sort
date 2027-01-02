import { useState } from 'react';
import { displayNames } from '@values-cards/shared';
import type { ScreenProps } from '../App';
import { Button, Page, Title } from '../components/ui';
import { Reason } from '../components/GameHeader';

export function Lobby({ session, me, inviteLink, link, actions }: ScreenProps) {
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);
  if (!session) return <Page><p className="text-ink-muted">Connecting…</p></Page>;
  const people = Object.entries(session.participants);
  // Only people who are connected are here: someone who left stays on the list as Away (N5).
  const here = people.filter(([, p]) => p.connected).length;
  const names = displayNames(session.participants);
  const isHost = me !== null && session.participants[me]?.role === 'facilitator';
  // I4: Start stays visible but disabled until there is someone to play with, and says why.
  const startBlocker =
    link !== 'online' ? 'Reconnecting… Start works again once you are back online' : here < 2 ? 'Waiting for someone to join' : starting ? 'Starting…' : null;
  return (
    <Page>
      <Title sub={isHost ? 'Share the code or the link so people can join.' : 'You are in. The host will start when everyone is here.'}>
        {session.config.title}
      </Title>
      <section className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5">
        <p className="flex items-baseline gap-3">
          <span className="text-sm font-semibold text-ink-muted">Code</span>
          <strong aria-label="Session code" className="font-display text-4xl tracking-widest text-ink">
            {session.code}
          </strong>
        </p>
        {inviteLink ? (
          <p className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink-muted">Link</span>
            <span aria-label="Invite link" className="break-all text-ink select-all">
              {inviteLink}
            </span>
            {typeof navigator !== 'undefined' && navigator.clipboard ? (
              <Button
                tone="quiet"
                className="mt-2 self-start"
                onClick={() => {
                  void navigator.clipboard.writeText(inviteLink).then(
                    () => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2_000);
                    },
                    () => setCopied(false),
                  );
                }}
              >
                {copied ? 'Link copied' : 'Copy link'}
              </Button>
            ) : null}
          </p>
        ) : null}
      </section>
      <section className="flex flex-col gap-3">
        {/* Not a heading: in play, the one level-2 heading on screen is the card being sorted. */}
        <p className="text-sm font-semibold text-ink-muted">{here === 1 ? '1 person here' : `${here} people here`}</p>
        <ul aria-label="Who's here" className="flex flex-col gap-2">
          {people.map(([id, p]) => (
            <li key={id} className="flex items-center justify-between rounded-card border border-line bg-surface px-4 py-3 text-ink">
              <span className="font-semibold">
                {names[id]}
                {id === me ? <span className="font-normal text-ink-muted"> (you)</span> : null}
              </span>
              <span className="text-sm text-ink-muted">{p.role === 'facilitator' ? (p.connected ? 'Host' : 'Host · Away') : p.connected ? 'Here' : 'Away'}</span>
            </li>
          ))}
        </ul>
      </section>
      <p className="rounded-card bg-highlight p-4 text-ink">There are no right answers, and nothing you pick is shared unless you choose to share it.</p>
      {isHost ? (
        <div className="flex flex-col gap-2">
          <Button
            onClick={() => {
              setStarting(true);
              actions.startGame();
              // If the start is lost on the way, let the host try again.
              setTimeout(() => setStarting(false), 5_000);
            }}
            disabled={startBlocker !== null}
            aria-describedby="start-reason"
          >
            Start the game
          </Button>
          <Reason id="start-reason">{startBlocker}</Reason>
        </div>
      ) : null}
      <Button tone="quiet" onClick={actions.leave}>
        Leave
      </Button>
    </Page>
  );
}
