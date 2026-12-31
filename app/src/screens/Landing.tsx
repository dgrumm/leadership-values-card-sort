import { useState, type FormEvent } from 'react';
import type { ScreenProps } from '../App';
import { Button, Page, TextField, Title } from '../components/ui';

const NOTICES = {
  expired: 'That session has ended. Sessions last 24 hours.',
  notFound: "We couldn't find a session with that code. Check it and try again.",
};

export function Landing({ player, savedSolo, connecting, lastSession, error, actions }: ScreenProps) {
  const [code, setCode] = useState('');
  const valid = /^[A-Z0-9]{6}$/.test(code.trim().toUpperCase());
  const notice = player.kind === 'landing' && player.notice ? NOTICES[player.notice] : null;
  const unfinished = savedSolo && savedSolo.step !== 'done' ? savedSolo : null;
  const [confirmNew, setConfirmNew] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) actions.enterCode(code);
  }

  return (
    <Page>
      <Title sub="Sort a deck of values down to the few that matter most to you, on your own or with a group.">Values Cards</Title>
      {notice ? <p role="status" className="rounded-card border border-line bg-highlight p-4 text-ink">{notice}</p> : null}
      {error ? (
        <p role="alert" className="rounded-card border border-line bg-highlight p-4 text-ink">
          {error}
        </p>
      ) : null}
      {connecting ? (
        <p role="status" className="rounded-card border border-line bg-highlight p-4 text-ink">
          Reconnecting to your session…
        </p>
      ) : lastSession ? (
        <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
          <p className="text-ink">You're still in group session {lastSession}.</p>
          <Button tone="quiet" onClick={() => actions.resume(lastSession)}>
            Back to your session
          </Button>
        </section>
      ) : null}
      <section className="flex flex-col gap-3">
        <Button onClick={actions.chooseCreate}>Start a group session</Button>
        <p className="text-sm text-ink-muted">You get a code to share. Everyone joins on their own phone or laptop.</p>
      </section>
      <section className="flex flex-col gap-3">
        {unfinished ? (
          <>
            <Button tone="quiet" onClick={actions.playSolo}>
              Continue your sort
            </Button>
            <p className="text-sm text-ink-muted">
              You're on round {unfinished.round} of {unfinished.rounds.length}.{' '}
              <button type="button" className="inline-flex min-h-11 items-center text-accent underline" onClick={() => setConfirmNew(true)}>
                Start a new one instead
              </button>
            </p>
          </>
        ) : (
          <>
            <Button tone="quiet" onClick={savedSolo ? actions.playSolo : actions.newSolo}>
              {savedSolo ? 'See your last result' : 'Sort on your own'}
            </Button>
            <p className="text-sm text-ink-muted">
              {savedSolo ? (
                <>
                  Or{' '}
                  <button type="button" className="inline-flex min-h-11 items-center text-accent underline" onClick={() => setConfirmNew(true)}>
                    sort on your own again
                  </button>
                  .
                </>
              ) : (
                'Just you, at your own pace. Nothing you pick leaves this device.'
              )}
            </p>
          </>
        )}
      </section>
      {confirmNew ? (
        <div role="group" aria-label="Start a new sort?" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
          <p className="text-ink">{unfinished ? 'Starting a new sort clears the one you are in the middle of.' : 'Starting a new sort clears your last result from this device.'}</p>
          <Button onClick={actions.newSolo}>Yes, start a new sort</Button>
          <Button tone="quiet" onClick={() => setConfirmNew(false)}>
            {unfinished ? 'Keep my sort' : 'Keep my result'}
          </Button>
        </div>
      ) : null}
      <form onSubmit={submit} className="flex flex-col gap-3 border-t border-line pt-8">
        <TextField label="Session code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" maxLength={6} placeholder="ABC234" />
        <Button type="submit" tone="quiet" disabled={!valid} aria-describedby={valid ? undefined : 'join-reason'}>
          Join
        </Button>
        {valid ? null : (
          <p id="join-reason" className="text-center text-sm text-ink-muted">
            Enter the 6-character code you were given
          </p>
        )}
      </form>
    </Page>
  );
}
