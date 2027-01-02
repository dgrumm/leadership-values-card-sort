import { Server } from 'partyserver';
import type { Connection, WSMessage } from 'partyserver';
import {
  ClientMessageSchema,
  IntentSchema,
  ServerMessageSchema,
  applyIntent,
  expire,
  initialSession,
  type Event,
  type GameConfig,
  type ServerMessage,
  type SessionState,
} from '@values-cards/shared';
import { mintParticipantToken, verifyCreatorToken, verifyParticipantToken } from './token';
import type { Env } from './env';

export type { Env };

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** What devices get: the session without the server's replay bookkeeping (N14). */
function forDevices(state: SessionState): Omit<SessionState, 'processedIntents' | 'processedJoins'> {
  const rest: Partial<SessionState> = { ...state };
  delete rest.processedIntents;
  delete rest.processedJoins;
  return rest as Omit<SessionState, 'processedIntents' | 'processedJoins'>;
}

interface ConnState {
  participantId?: string;
}

/**
 * The single writer for a session. Hosts the shared reducer and adds only what it can't
 * own: transport, auth, persistence, versions and expiry. Every message is checked against
 * its schema on the way in and on the way out (F8).
 */
export class SessionServer extends Server<Env> {
  static override options = { hibernate: true };

  private session: SessionState | null = null;
  /** The release this Worker runs, read once from the built page it serves (N12). */
  private build: Promise<string> | null = null;

  private release(): Promise<string> {
    this.build ??= readBuild(this.env);
    return this.build;
  }

  override async onStart(): Promise<void> {
    // Read the release here, before any message is let in, so no answer waits on it later.
    const [session] = await Promise.all([this.ctx.storage.get<SessionState>('state'), this.release()]);
    this.session = session ?? null;
  }

  override async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/internal/init') {
      if (this.session) return new Response('session code already in use', { status: 409 });
      const { code, config } = (await request.json()) as { code: string; config: GameConfig };
      this.session = initialSession(code, config);
      await this.ctx.storage.put('state', this.session);
      await this.ctx.storage.setAlarm(Date.now() + SESSION_TTL_MS);
      return new Response(null, { status: 201 });
    }
    return new Response('not found', { status: 404 });
  }

  override onConnect(connection: Connection<ConnState>): void {
    if (!this.session) {
      this.send(connection, { type: 'error', code: 'NOT_FOUND', message: 'unknown or expired session code' });
      connection.close(1008, 'not_found');
    }
  }

  override async onMessage(connection: Connection<ConnState>, raw: WSMessage): Promise<void> {
    if (!this.session) return;
    let json: unknown;
    try {
      json = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw as ArrayBuffer));
    } catch {
      return this.send(connection, { type: 'error', code: 'INVALID_MESSAGE', message: 'message must be JSON' });
    }
    const message = ClientMessageSchema.safeParse(json);
    if (!message.success) return this.send(connection, { type: 'error', code: 'INVALID_MESSAGE', message: message.error.message });
    // Wait for the release first. A snapshot must be taken and sent with no wait in between:
    // another join let in during a wait reaches this socket first, and the older snapshot
    // sent after it would then hide that person (seen as G1 failing on a cold start).
    const build = await this.release();

    if (message.data.type === 'resync') {
      // Only someone in the session may read it (N13): a connection that hasn't joined or
      // rejoined gets nothing, and its rejoin brings the snapshot.
      if (!connection.state?.participantId) return;
      return this.send(connection, { type: 'state', version: this.session.version, state: forDevices(this.session), build });
    }
    if (message.data.type === 'ping') {
      return this.send(connection, { type: 'pong', version: this.session.version, build });
    }

    const { token, creatorToken, ...rest } = message.data as Record<string, unknown>;
    delete rest.isCreator; // only a verified creator token can make a facilitator
    delete rest.participantId; // only a verified participant token says who you are
    const secret = this.env.SESSION_TOKEN_SECRET as string;
    let input: Record<string, unknown> = rest;
    if (rest.type === 'join') {
      if (typeof creatorToken === 'string' && (await verifyCreatorToken(secret, this.session.code, creatorToken))) input = { ...rest, isCreator: true };
    } else {
      const participantId = typeof token === 'string' ? await verifyParticipantToken(secret, this.session.code, token) : null;
      if (!participantId) return this.send(connection, { type: 'error', code: 'AUTH', message: 'a valid participant token is required' });
      input = { ...rest, participantId };
    }

    const intent = IntentSchema.safeParse(input);
    if (!intent.success) return this.send(connection, { type: 'error', code: 'INVALID_INTENT', message: intent.error.message });

    const before = this.session;
    const result = applyIntent(before, intent.data);
    if ('rejection' in result) return this.send(connection, { type: 'error', ...result.rejection });
    this.session = result.state;
    if (result.state !== before) await this.ctx.storage.put('state', this.session);

    if (intent.data.type === 'join') {
      const participantId = this.session.processedJoins[intent.data.intentId] as string;
      connection.setState({ participantId });
      const participantToken = await mintParticipantToken(secret, this.session.code, participantId);
      this.send(connection, { type: 'welcome', participantId, participantToken, build });
    }
    if (intent.data.type === 'join' || intent.data.type === 'rejoin') {
      if (intent.data.type === 'rejoin') connection.setState({ participantId: intent.data.participantId });
      // Reconnect means resync: this socket gets the full snapshot, replay or not.
      this.send(connection, { type: 'state', version: this.session.version, state: forDevices(this.session), build });
    }
    for (const event of result.events) this.broadcastEvent(event, this.session.version);
  }

  override async onClose(connection: Connection<ConnState>): Promise<void> {
    // Answer the close, so the other end isn't left half-closed (browsers and the test pool
    // both wait for it).
    try {
      connection.close();
    } catch {
      // Already closed.
    }
    const participantId = connection.state?.participantId;
    const participant = participantId ? this.session?.participants[participantId] : undefined;
    if (!this.session || !participantId || !participant?.connected) return;
    // A reconnect can open the new socket before the old one finishes closing: the person is
    // still here as long as any socket of theirs is.
    for (const other of this.getConnections<ConnState>()) {
      if (other.id !== connection.id && other.state?.participantId === participantId) return;
    }
    const updated = { ...participant, connected: false };
    this.session = { ...this.session, version: this.session.version + 1, participants: { ...this.session.participants, [participantId]: updated } };
    await this.ctx.storage.put('state', this.session);
    this.broadcastEvent({ type: 'patch', patch: { participants: { [participantId]: updated } } }, this.session.version);
  }

  override async onAlarm(): Promise<void> {
    if (!this.session) return;
    // Keep only a tombstone (code + phase) so late messages get a clear "expired".
    this.session = expire(this.session);
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.put('state', this.session);
    for (const connection of this.getConnections<ConnState>()) {
      this.send(connection, { type: 'error', code: 'EXPIRED', message: 'this session has expired' });
      connection.close(1008, 'expired');
    }
  }

  private broadcastEvent(event: Event, version: number): void {
    const message: ServerMessage = event.type === 'nudge' ? event : event.type === 'state' ? { type: 'state', version, state: forDevices(event.state) } : { type: 'patch', version, patch: event.patch };
    const raw = JSON.stringify(ServerMessageSchema.parse(message));
    // Only to people in the session: a connection that hasn't joined hears nothing (N13).
    for (const connection of this.getConnections<ConnState>()) {
      if (!connection.state?.participantId) continue;
      try {
        connection.send(raw);
      } catch {
        // Closed already.
      }
    }
  }

  private send(connection: Connection, message: ServerMessage): void {
    const raw = JSON.stringify(ServerMessageSchema.parse(message));
    // A socket can close between its message arriving and the answer (a phone losing signal):
    // the answer is simply lost, and the client resyncs when it reconnects.
    try {
      connection.send(raw);
    } catch {
      // Closed already.
    }
  }
}

/**
 * The release name: the build id that `pnpm build` writes next to the page (app/dist/build.txt),
 * so the Worker and the page it serves always agree. Without a built page (unit tests), "dev".
 */
async function readBuild(env: Env): Promise<string> {
  try {
    const response = await env.ASSETS.fetch(new Request('http://assets.local/build.txt'));
    const text = response.ok ? (await response.text()).trim() : '';
    return /^[A-Za-z0-9._-]{1,64}$/.test(text) ? text : 'dev';
  } catch {
    return 'dev';
  }
}
