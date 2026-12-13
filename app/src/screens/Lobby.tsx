import type { ScreenProps } from '../App';
import { Page, Title } from '../components/ui';

export function Lobby({ session, me }: ScreenProps) {
  if (!session) return <Page><p className="text-ink-muted">Connecting…</p></Page>;
  const people = Object.entries(session.participants);
  const isHost = me !== null && session.participants[me]?.role === 'facilitator';
  return (
    <Page>
      <Title sub={isHost ? 'Share this code so people can join.' : 'You are in. The host will start when everyone is here.'}>
        {session.config.title}
      </Title>
      <p className="flex items-baseline gap-3 rounded-card border border-line bg-surface p-5">
        <span className="text-sm font-semibold text-ink-muted">Code</span>
        <strong aria-label="Session code" className="font-display text-4xl tracking-widest text-ink">
          {session.code}
        </strong>
      </p>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-ink-muted">{people.length === 1 ? '1 person here' : `${people.length} people here`}</h2>
        <ul aria-label="Who's here" className="flex flex-col gap-2">
          {people.map(([id, p]) => (
            <li key={id} className="flex items-center justify-between rounded-card border border-line bg-surface px-4 py-3 text-ink">
              <span className="font-semibold">
                {p.name}
                {id === me ? <span className="font-normal text-ink-muted"> (you)</span> : null}
              </span>
              <span className="text-sm text-ink-muted">{p.role === 'facilitator' ? 'Host' : p.connected ? 'Here' : 'Away'}</span>
            </li>
          ))}
        </ul>
      </section>
      <p className="rounded-card bg-highlight p-4 text-ink">There are no right answers, and nothing you pick is shared unless you choose to share it.</p>
    </Page>
  );
}
