import { Page } from '../../components/ui';

/** The moment between Start (or a reload) and this player's own sort being ready. */
export function GroupLoading() {
  return (
    <Page>
      <p role="status" className="text-ink-muted">
        Getting your cards ready…
      </p>
    </Page>
  );
}
