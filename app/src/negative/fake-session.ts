/**
 * Slice 2b (unhappy paths): a stand-in for the session server, for app tests in the browser
 * model (jsdom). It runs the real shared reducer, so the game's rules are the real ones, and
 * lets a test make the server refuse, go quiet or drop connections, which the real server
 * only does when something goes wrong. The app under test is the real App, unchanged: it
 * talks to this through the WebSocket and fetch the page would use.
 *
 * Locked with the slice 2b checks: changing it needs the owner's approval.
 */
import {
  ClientMessageSchema,
  GameConfigSchema,
  IntentSchema,
  ServerMessageSchema,
  applyIntent,
  initialSession,
  type Event,
  type ServerMessage,
  type SessionState,
} from '@values-cards/shared';
import { CLASSIC_TEMPLATE } from '@values-cards/decks/templates.js';

type Listener = (event: { data?: unknown; code?: number }) => void;

const CONNECTING = 0;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;

/** A refusal the test asks for: the next intent of this type is refused with this code. */
interface Refusal {
  type: string;
  code: string;
  /** Apply the intent anyway and then send the refusal, the way a second press of the same button is refused. */
  alsoApply: boolean;
}

export class FakeSocket {
  static readonly CONNECTING = CONNECTING;
  static readonly OPEN = OPEN;
  static readonly CLOSING = CLOSING;
  static readonly CLOSED = CLOSED;
  readonly CONNECTING = CONNECTING;
  readonly OPEN = OPEN;
  readonly CLOSING = CLOSING;
  readonly CLOSED = CLOSED;

  readyState = CONNECTING;
  participantId: string | null = null;
  /** A silent socket stays open but nothing goes through it, either way (a phone asleep). */
  silent = false;
  private listeners = new Map<string, Listener[]>();

  constructor(
    readonly url: string,
    private readonly server: FakeSessionServer,
  ) {
    server.sockets.push(this);
    queueMicrotask(() => {
      if (this.readyState !== CONNECTING) return;
      if (!server.reachable) {
        this.readyState = CLOSED;
        this.emit('error', {});
        this.emit('close', { code: 1006 });
        return;
      }
      this.readyState = OPEN;
      this.emit('open', {});
      server.opened(this);
    });
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((l) => l !== listener));
  }

  send(raw: string): void {
    if (this.readyState !== OPEN) throw new Error('send on a socket that is not open');
    if (this.silent) return;
    queueMicrotask(() => this.server.receive(this, raw));
  }

  close(): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    queueMicrotask(() => {
      this.server.closed(this);
      this.emit('close', { code: 1000 });
    });
  }

  /** The server's side of a message: arrives a moment later, unless the socket is silent or closed. */
  deliver(message: ServerMessage): void {
    const raw = JSON.stringify(ServerMessageSchema.parse(message));
    queueMicrotask(() => {
      if (this.readyState === OPEN && !this.silent) this.emit('message', { data: raw });
    });
  }

  /** The server drops the connection (a restart, a network blip). */
  drop(): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.server.closed(this);
    queueMicrotask(() => this.emit('close', { code: 1006 }));
  }

  private emit(type: string, event: { data?: unknown; code?: number }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

export class FakeSessionServer {
  state: SessionState;
  readonly sockets: FakeSocket[] = [];
  /** Every intent the server received, in order, after credentials were checked. */
  readonly received: Record<string, unknown>[] = [];
  reachable = true;
  /** The release this server says it runs, sent with every welcome, snapshot answer and pong (N12). Unset: an older server that sends none. */
  build: string | undefined = undefined;
  private secret = 'one';
  private refusals: Refusal[] = [];
  private nextId = 0;

  constructor(readonly code = 'TEST23') {
    this.state = initialSession(code, GameConfigSchema.parse(CLASSIC_TEMPLATE));
  }

  get creatorToken(): string {
    return `creator-${this.code}-${this.secret}`;
  }

  /** Installs this server as the page's WebSocket and fetch. */
  install(): () => void {
    const previousWs = globalThis.WebSocket;
    const previousFetch = globalThis.fetch;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the class below closes over this server.
    const server = this;
    class BoundSocket extends FakeSocket {
      constructor(url: string) {
        super(url, server);
      }
    }
    globalThis.WebSocket = BoundSocket as unknown as typeof WebSocket;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/session') && init?.method === 'POST') {
        return new Response(JSON.stringify({ code: this.code, creatorToken: this.creatorToken }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;
    return () => {
      globalThis.WebSocket = previousWs;
      globalThis.fetch = previousFetch;
    };
  }

  /** The next intent of this type is refused with this code. */
  refuseNext(type: string, code: string, options: { alsoApply?: boolean } = {}): void {
    this.refusals.push({ type, code, alsoApply: options.alsoApply ?? false });
  }

  /** The token secret is replaced: every token minted before now is refused. */
  replaceSecret(): void {
    this.secret = `${this.secret}+`;
  }

  /** The session ends after its 24 hours: only the code and the phase are left. */
  expire(): void {
    this.state = { ...this.state, phase: 'expired', version: this.state.version + 1, participants: {}, reveals: {}, processedIntents: {}, processedJoins: {} };
    for (const socket of this.open()) {
      socket.deliver({ type: 'error', code: 'EXPIRED', message: 'this session has expired' });
      queueMicrotask(() => socket.drop());
    }
  }

  /** Someone who is not in this test joins, the way another device would. Returns their id. */
  joinOther(name: string, options: { host?: boolean } = {}): string {
    const intentId = crypto.randomUUID();
    const result = applyIntent(this.state, { type: 'join', intentId, name, ...(options.host ? { isCreator: true } : {}) }, { newParticipantId: () => this.newId(), now: () => Date.now() });
    if ('rejection' in result) throw new Error(`${name} could not join: ${result.rejection.code}`);
    this.commit(result.state, result.events);
    return result.state.processedJoins[intentId]!;
  }

  /** Another device's person does something, such as the host starting or ending the game. */
  applyFor(participantId: string, intent: Record<string, unknown>): void {
    const parsed = IntentSchema.parse({ intentId: crypto.randomUUID(), ...intent, participantId });
    const result = applyIntent(this.state, parsed, { newParticipantId: () => this.newId(), now: () => Date.now() });
    if ('rejection' in result) throw new Error(`refused: ${result.rejection.code}`);
    this.commit(result.state, result.events);
  }

  /** Another device's connection comes back. */
  reconnectOther(participantId: string): void {
    this.applyFor(participantId, { type: 'rejoin' });
  }

  /** Another device's connection closes: that person shows as away. */
  disconnectOther(participantId: string): void {
    const participant = this.state.participants[participantId];
    if (!participant) return;
    const updated = { ...participant, connected: false };
    this.commit({ ...this.state, version: this.state.version + 1, participants: { ...this.state.participants, [participantId]: updated } }, [
      { type: 'patch', patch: { participants: { [participantId]: updated } } },
    ]);
  }

  /** Drops every open connection at once. */
  dropAll(): void {
    for (const socket of this.open()) socket.drop();
  }

  open(): FakeSocket[] {
    return this.sockets.filter((s) => s.readyState === OPEN);
  }

  receive(socket: FakeSocket, raw: string): void {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return socket.deliver({ type: 'error', code: 'INVALID_MESSAGE', message: 'message must be JSON' });
    }
    const message = ClientMessageSchema.safeParse(json);
    if (!message.success) return socket.deliver({ type: 'error', code: 'INVALID_MESSAGE', message: message.error.message });
    if (message.data.type === 'resync') return socket.deliver(this.withBuild({ type: 'state', version: this.state.version, state: this.state }));
    if (message.data.type === 'ping') return socket.deliver(this.withBuild({ type: 'pong', version: this.state.version }));

    const { token, creatorToken, ...rest } = message.data as Record<string, unknown>;
    delete rest.isCreator;
    delete rest.participantId;
    let input: Record<string, unknown> = rest;
    if (rest.type === 'join') {
      if (creatorToken === this.creatorToken) input = { ...rest, isCreator: true };
    } else {
      const participantId = typeof token === 'string' ? this.verify(token) : null;
      if (!participantId) return socket.deliver({ type: 'error', code: 'AUTH', message: 'a valid participant token is required' });
      input = { ...rest, participantId };
    }
    const intent = IntentSchema.safeParse(input);
    if (!intent.success) return socket.deliver({ type: 'error', code: 'INVALID_INTENT', message: intent.error.message });
    this.received.push(intent.data);

    const refusal = this.refusals.find((r) => r.type === intent.data.type);
    if (refusal) {
      this.refusals = this.refusals.filter((r) => r !== refusal);
      if (!refusal.alsoApply) return socket.deliver({ type: 'error', code: refusal.code, message: `refused: ${refusal.code.toLowerCase()}` });
    }

    const result = applyIntent(this.state, intent.data, { newParticipantId: () => this.newId(), now: () => Date.now() });
    if ('rejection' in result) return socket.deliver({ type: 'error', ...result.rejection });
    const before = this.state;
    if (intent.data.type === 'join') {
      const participantId = result.state.processedJoins[intent.data.intentId]!;
      socket.participantId = participantId;
      socket.deliver(this.withBuild({ type: 'welcome', participantId, participantToken: this.mint(participantId) }));
    }
    if (intent.data.type === 'rejoin') socket.participantId = intent.data.participantId;
    this.state = result.state;
    if (intent.data.type === 'join' || intent.data.type === 'rejoin') socket.deliver(this.withBuild({ type: 'state', version: this.state.version, state: this.state }));
    if (this.state !== before || result.events.length > 0) this.broadcast(result.events);
    if (refusal?.alsoApply) socket.deliver({ type: 'error', code: refusal.code, message: `refused: ${refusal.code.toLowerCase()}` });
  }

  /** The real server answers a connection to a code it doesn't know with NOT_FOUND and closes it. */
  opened(socket: FakeSocket): void {
    if (socket.url.includes(`/api/session/${this.code}/ws`)) return;
    socket.deliver({ type: 'error', code: 'NOT_FOUND', message: 'unknown or expired session code' });
    queueMicrotask(() => socket.drop());
  }

  closed(socket: FakeSocket): void {
    const participantId = socket.participantId;
    if (!participantId) return;
    if (this.open().some((other) => other !== socket && other.participantId === participantId)) return;
    const participant = this.state.participants[participantId];
    if (!participant?.connected) return;
    this.disconnectOther(participantId);
  }

  /** Adds the release this server runs, when it says one. */
  private withBuild(message: ServerMessage): ServerMessage {
    return this.build === undefined ? message : ({ ...message, build: this.build } as unknown as ServerMessage);
  }

  private commit(state: SessionState, events: Event[]): void {
    this.state = state;
    this.broadcast(events);
  }

  private broadcast(events: Event[]): void {
    for (const event of events) {
      const message: ServerMessage =
        event.type === 'nudge' ? event : event.type === 'state' ? { type: 'state', version: this.state.version, state: event.state } : { type: 'patch', version: this.state.version, patch: event.patch };
      for (const socket of this.open()) socket.deliver(message);
    }
  }

  private mint(participantId: string): string {
    return `${participantId}.${this.secret}`;
  }

  private verify(token: string): string | null {
    const dot = token.indexOf('.');
    if (dot < 0) return null;
    return token.slice(dot + 1) === this.secret ? token.slice(0, dot) : null;
  }

  private newId(): string {
    this.nextId++;
    return `00000000-0000-4000-8000-${String(this.nextId).padStart(12, '0')}`;
  }
}
