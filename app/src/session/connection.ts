import { initialSync, receive, type ServerMessage, type SessionState, type SyncState } from '@values-cards/shared';
import { loadCredentials, saveCredentials } from './credentials';

export interface ConnectionEvents {
  onSession(session: SessionState): void;
  onWelcome(participantId: string): void;
  onError(code: string, message: string): void;
}

/**
 * One live connection to a session on this same origin. Messages are schema-checked and
 * version-checked by the shared sync client; a missed update triggers a snapshot request.
 */
export class SessionConnection {
  private ws: WebSocket | null = null;
  private sync: SyncState = initialSync;

  constructor(
    readonly code: string,
    private readonly events: ConnectionEvents,
  ) {}

  open(first: Record<string, unknown>): void {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${scheme}://${location.host}/api/session/${this.code}/ws`);
    this.ws = ws;
    ws.addEventListener('open', () => ws.send(JSON.stringify(first)));
    ws.addEventListener('message', (event) => this.handle(String(event.data)));
    // A socket that fails to open says so, rather than leaving the screen waiting (I4).
    ws.addEventListener('error', () => {
      if (this.ws === ws && !this.sync.session) this.events.onError('NETWORK', 'Could not reach the session.');
    });
  }

  sendIntent(intent: Record<string, unknown>): void {
    const { participantToken } = loadCredentials(this.code);
    this.ws?.send(JSON.stringify({ ...intent, intentId: crypto.randomUUID(), token: participantToken }));
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }

  private handle(raw: string): void {
    const result = receive(this.sync, raw);
    this.sync = result.sync;
    if (result.reply) this.ws?.send(JSON.stringify(result.reply));
    const message: ServerMessage | undefined = result.message;
    if (message?.type === 'welcome') {
      saveCredentials(this.code, { participantId: message.participantId, participantToken: message.participantToken });
      this.events.onWelcome(message.participantId);
    } else if (message?.type === 'error') {
      this.events.onError(message.code, message.message);
    }
    if (this.sync.session && !result.dropped && !result.reply) this.events.onSession(this.sync.session);
  }
}

export async function createSession(): Promise<{ code: string; creatorToken: string }> {
  const response = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (!response.ok) throw new Error((await response.text()) || `Could not create a session (${response.status})`);
  return (await response.json()) as { code: string; creatorToken: string };
}
