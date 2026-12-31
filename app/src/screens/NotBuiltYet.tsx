import type { ScreenProps } from '../App';
import { Page, Title } from '../components/ui';

/** Slice 0 builds no game features. Screens from slice 1 on render this until they exist. */
export function NotBuiltYet({ actions }: ScreenProps) {
  return (
    <Page>
      <Title sub="This part of the game arrives in a later build.">Coming soon</Title>
      <button type="button" className="text-left text-accent underline" onClick={actions.leave}>
        Back to start
      </button>
    </Page>
  );
}
