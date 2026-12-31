import { GameConfigSchema, type GameConfig } from '@values-cards/shared';
import { CLASSIC_TEMPLATE } from '@values-cards/decks/templates.js';
import { HEALTH_PATH, healthBody } from './health';
import { randomCode } from './code';
import { mintCreatorToken } from './token';
import { MISSING_SECRET_MESSAGE, missingSecret, type Env } from './env';
import { SessionServer } from './session';

export { SessionServer };

const SESSION_PATH = '/api/session';
const WS_PATH = /^\/api\/session\/([A-Z0-9]{6})\/ws$/;
const MAX_CODE_ATTEMPTS = 5;

async function createSession(env: Env, secret: string, config: GameConfig): Promise<{ code: string; creatorToken: string }> {
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    const code = randomCode();
    const stub = env.Session.get(env.Session.idFromName(code));
    const response = await stub.fetch('http://session/internal/init', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, config }),
    });
    if (response.status === 201) return { code, creatorToken: await mintCreatorToken(secret, code) };
  }
  throw new Error('could not allocate a unique session code');
}

/**
 * One origin: this Worker serves the built page (through the ASSETS binding), the API and
 * the live connection. There is no dev proxy, so local, test and deployed all share one shape.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    if (url.pathname === HEALTH_PATH) return Response.json(healthBody());

    if (missingSecret(env)) return new Response(MISSING_SECRET_MESSAGE, { status: 500 });
    const secret = env.SESSION_TOKEN_SECRET as string;

    if (request.method === 'POST' && url.pathname === SESSION_PATH) {
      const body = (await request.json().catch(() => ({}))) as { config?: unknown };
      // The bundled game goes through the schema too, so the stored config is exactly what clients parse.
      const parsed = GameConfigSchema.safeParse(body.config ?? CLASSIC_TEMPLATE);
      if (!parsed.success) return Response.json({ error: 'invalid config' }, { status: 400 });
      return Response.json(await createSession(env, secret, parsed.data));
    }

    const ws = url.pathname.match(WS_PATH);
    if (ws) {
      const stub = env.Session.get(env.Session.idFromName(ws[1] as string));
      return stub.fetch(request);
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
