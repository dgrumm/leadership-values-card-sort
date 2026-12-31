import { useState, type FormEvent } from 'react';
import type { ScreenProps } from '../App';
import { Button, Page, TextField, Title } from '../components/ui';

export function Naming({ player, error, connecting, actions }: ScreenProps) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const code = player.kind === 'naming' ? player.code : null;
  const creating = code === null;
  const trimmed = name.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!trimmed || busy) return;
    setBusy(true);
    if (creating) await actions.create(trimmed);
    else actions.join(code, trimmed);
    setBusy(false);
  }

  return (
    <Page>
      <Title sub={creating ? 'You will host this session.' : `Joining session ${code}.`}>What should the group call you?</Title>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" autoFocus hint="Shown to everyone in this session." />
        {error ? <p role="alert" className="text-ink">{error}</p> : null}
        <Button type="submit" disabled={!trimmed || busy || connecting} aria-describedby="name-reason">
          {creating ? 'Create session' : 'Join session'}
        </Button>
        <p id="name-reason" role="status" className="text-center text-sm text-ink-muted">
          {connecting ? 'Connecting…' : trimmed ? '' : 'Type your name to continue'}
        </p>
        <Button tone="quiet" onClick={actions.leave}>
          Back
        </Button>
      </form>
    </Page>
  );
}
