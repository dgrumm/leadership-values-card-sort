import type { SessionServer } from './session';

export interface Env {
  Session: DurableObjectNamespace<SessionServer>;
  /** The built app (app/dist), served from the same origin as the API and the socket. */
  ASSETS: Fetcher;
  SESSION_TOKEN_SECRET?: string;
}

/**
 * F10: the one message every missing-secret path shows. It names the setting and says how
 * to fix it, locally and on a deployed Worker.
 */
export const MISSING_SECRET_MESSAGE =
  'SESSION_TOKEN_SECRET is not set. It signs every player token, so the app will not start without it.\n' +
  '  Local:    pnpm secret:local   (writes party/.dev.vars with a random value)\n' +
  '  Deployed: pnpm --filter @values-cards/party exec wrangler secret put SESSION_TOKEN_SECRET';

export function missingSecret(env: Pick<Env, 'SESSION_TOKEN_SECRET'>): boolean {
  return !env.SESSION_TOKEN_SECRET || env.SESSION_TOKEN_SECRET.trim().length < 16;
}
