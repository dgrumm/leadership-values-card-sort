import { initialSync, receive, type DeviceState, type ServerMessage, type SyncState } from '@values-cards/shared';
import { loadCredentials, saveCredentials } from './credentials';

export type LinkStatus = 'online' | 'offline' | 'reconnecting';

export interface ConnectionEvents {
  onSession(session: DeviceState): void;
  /** The server runs a release other than this page's (N12). */
  onNewRelease?(): void;
  onWelcome(participantId: string): void;
  onError(code: string, message: string): void;
  /** The link to the session dropped, came back, or the device went offline. */
  onStatus?(status: LinkStatus): void;
}

const HEARTBEAT_MS = 10_000;
/** No answer to the heartbeat for this long means the link is dead even if the socket looks open. */
const DEAD_AFTER_MS = 25_000;
const RETRY_MS = [500, 1_000, 2_000, 4_000];

/**
 * One live connection to a session on this same origin. Messages are schema-checked and
 * version-checked by the shared sync client; a missed update triggers a snapshot request.
 *
 * Losing the connection is normal on a phone, so it comes back by itself: on any drop it
 * reopens and rejoins with this device's token, and the server answers with a full snapshot
 * (reconnect means resync). When the device goes offline it stops trying until it's back.
 * A heartbeat asks for the server's version now and then, so an update lost on the way is
 * noticed even when nothing else is happening.
 */
export class SessionConnection {
  private ws: WebSocket | null = null;
  private sync: SyncState = initialSync;
  private closed = false;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private status: LinkStatus = 'online';
  private heardAt = Date.now();
  private readonly onOffline = () => {
    this.setStatus('offline');
    this.ws?.close();
  };
  private readonly onOnline = () => {
    this.attempt = 0;
    this.reopen(0);
  };

  constructor(
    readonly code: string,
    private readonly events: ConnectionEvents,
  ) {}

  /** Opens the socket and sends `first` (a join, or a rejoin after a reload). */
  open(first: Record<string, unknown>): void {
    addEventListener('offline', this.onOffline);
    addEventListener('online', this.onOnline);
    this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS);
    this.connect(first);
  }

  /** Pings, and closes a socket that has gone quiet: a phone can lose signal without an offline event. */
  private beat(): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (Date.now() - this.heardAt > DEAD_AFTER_MS) {
      // Don't wait for the browser to notice: a dead link can take a minute to report its close.
      this.ws = null;
      ws.close();
      this.reopen(0);
      return;
    }
    ws.send(JSON.stringify({ type: 'ping' }));
  }

  private connect(first: Record<string, unknown>): void {
    this.heardAt = Date.now();
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${scheme}://${location.host}/api/session/${this.code}/ws`);
    this.ws = ws;
    ws.addEventListener('open', () => ws.send(JSON.stringify(first)));
    ws.addEventListener('message', (event) => {
      if (this.ws === ws) this.handle(String(event.data));
    });
    // A socket that fails before the first snapshot says so, rather than leaving the screen waiting (I4).
    ws.addEventListener('error', () => {
      if (this.ws === ws && !this.sync.session) this.events.onError('NETWORK', 'Could not reach the session.');
    });
    ws.addEventListener('close', () => {
      if (this.ws !== ws || this.closed) return;
      this.ws = null;
      // Only a session we were already in comes back by itself; a first join that failed is reported above.
      if (!this.sync.session) return;
      if (navigator.onLine === false) this.setStatus('offline');
      else this.reopen(RETRY_MS[Math.min(this.attempt++, RETRY_MS.length - 1)]!);
    });
  }

  private reopen(delay: number): void {
    if (this.closed) return;
    if (this.retry) clearTimeout(this.retry);
    if (this.status === 'online') this.setStatus('reconnecting');
    this.retry = setTimeout(() => {
      this.retry = null;
      if (this.closed || (this.ws && this.ws.readyState <= WebSocket.OPEN)) return;
      const { participantToken } = loadCredentials(this.code);
      if (!participantToken) return;
      this.connect({ type: 'rejoin', intentId: crypto.randomUUID(), token: participantToken });
    }, delay);
  }

  private setStatus(status: LinkStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.events.onStatus?.(status);
  }

  /** True once the first snapshot has arrived. */
  hasSession(): boolean {
    return this.sync.session !== null;
  }

  /** Sends an intent if the link is up. Progress that can't go now is sent again on reconnect by the app. */
  sendIntent(intent: Record<string, unknown>): void {
    const { participantToken } = loadCredentials(this.code);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ ...intent, intentId: crypto.randomUUID(), token: participantToken }));
  }

  close(): void {
    this.closed = true;
    removeEventListener('offline', this.onOffline);
    removeEventListener('online', this.onOnline);
    if (this.retry) clearTimeout(this.retry);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.ws?.close();
    this.ws = null;
  }

  private handle(raw: string): void {
    this.heardAt = Date.now();
    const result = receive(this.sync, raw);
    // A message that passed the schema may name the server's release; another one than this
    // page's means a deploy happened while the page was open.
    if (!result.dropped) {
      const build = (JSON.parse(raw) as { build?: unknown }).build;
      if (typeof build === 'string' && build !== __APP_BUILD__) this.events.onNewRelease?.();
    }
    this.sync = result.sync;
    if (result.reply) this.ws?.send(JSON.stringify(result.reply));
    const message: ServerMessage | undefined = result.message;
    if (message?.type === 'welcome') {
      saveCredentials(this.code, { participantId: message.participantId, participantToken: message.participantToken });
      this.events.onWelcome(message.participantId);
    } else if (message?.type === 'error') {
      this.events.onError(message.code, message.message);
    }
    const type = (JSON.parse(raw) as { type?: string }).type;
    if (this.sync.session && !result.dropped && !result.reply && (type === 'state' || type === 'patch')) {
      if (type === 'state') {
        this.attempt = 0;
        this.setStatus('online');
      }
      this.events.onSession(this.sync.session);
    }
  }
}

export async function createSession(): Promise<{ code: string; creatorToken: string }> {
  const response = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (!response.ok) throw new Error((await response.text()) || `Could not create a session (${response.status})`);
  return (await response.json()) as { code: string; creatorToken: string };
}
