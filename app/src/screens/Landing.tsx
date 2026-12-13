import { useState, type FormEvent } from 'react';
import type { ScreenProps } from '../App';
import { Button, Page, TextField, Title } from '../components/ui';

const NOTICES = {
  expired: 'That session has ended. Sessions last 24 hours.',
  notFound: "We couldn't find a session with that code. Check it and try again.",
};

export function Landing({ player, actions }: ScreenProps) {
  const [code, setCode] = useState('');
  const valid = /^[A-Z0-9]{6}$/.test(code.trim().toUpperCase());
  const notice = player.kind === 'landing' && player.notice ? NOTICES[player.notice] : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) actions.enterCode(code);
  }

  return (
    <Page>
      <Title sub="Sort a deck of values down to the few that matter most to you, on your own or with a group.">Values Cards</Title>
      {notice ? <p role="status" className="rounded-card border border-line bg-highlight p-4 text-ink">{notice}</p> : null}
      <section className="flex flex-col gap-3">
        <Button onClick={actions.chooseCreate}>Start a group session</Button>
        <p className="text-sm text-ink-muted">You get a code to share. Everyone joins on their own phone or laptop.</p>
      </section>
      <form onSubmit={submit} className="flex flex-col gap-3 border-t border-line pt-8">
        <TextField label="Session code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" maxLength={6} placeholder="ABC234" />
        <Button type="submit" tone="quiet" disabled={!valid}>
          Join
        </Button>
      </form>
    </Page>
  );
}
