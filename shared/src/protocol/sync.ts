import { ServerMessageSchema, type ServerMessage } from '../schemas/messages.js';
import type { SessionState } from '../schemas/session.js';

/**
 * Client side of the versioned protocol (F8). Every server message is parsed against its
 * schema; anything that doesn't parse is dropped. A patch is applied only when it is the
 * next version. A patch from further ahead means an update was missed, so the client asks
 * for a full snapshot instead of guessing.
 */
export interface SyncState {
  session: SessionState | null;
  /** True after a resync request until the snapshot arrives, so we ask only once. */
  awaitingSnapshot: boolean;
}

export const initialSync: SyncState = { session: null, awaitingSnapshot: false };

export interface Received {
  sync: SyncState;
  /** A message the client should send back (only ever a resync request). */
  reply?: { type: 'resync' };
  /** Non-state messages, passed through for the UI. */
  message?: Exclude<ServerMessage, { type: 'state' } | { type: 'patch' } | { type: 'pong' }>;
  dropped?: string;
}

export function receive(sync: SyncState, raw: string): Received {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { sync, dropped: 'not JSON' };
  }
  const parsed = ServerMessageSchema.safeParse(json);
  if (!parsed.success) return { sync, dropped: parsed.error.message };
  const msg = parsed.data;

  if (msg.type === 'state') {
    if (sync.session && msg.version < sync.session.version) return { sync, dropped: 'stale snapshot' };
    return { sync: { session: msg.state, awaitingSnapshot: false } };
  }
  if (msg.type === 'patch') {
    const current = sync.session;
    if (current && msg.version <= current.version) return { sync, dropped: 'already have this version' };
    if (!current || msg.version > current.version + 1) {
      if (sync.awaitingSnapshot) return { sync, dropped: 'waiting for snapshot' };
      return { sync: { ...sync, awaitingSnapshot: true }, reply: { type: 'resync' } };
    }
    return { sync: { session: applyPatch(current, msg.patch, msg.version), awaitingSnapshot: false } };
  }
  if (msg.type === 'pong') {
    // The heartbeat's answer. Behind the server means an update (or a snapshot) went missing,
    // so ask again, even if a snapshot was asked for before: that one may be lost too.
    if (!sync.session || msg.version > sync.session.version) return { sync: { ...sync, awaitingSnapshot: true }, reply: { type: 'resync' } };
    return { sync };
  }
  return { sync, message: msg };
}

/** Records (participants, reveals) merge by key; everything else replaces. */
export function applyPatch(state: SessionState, patch: Partial<SessionState>, version: number): SessionState {
  const next: SessionState = { ...state, ...patch, version };
  if (patch.participants) next.participants = { ...state.participants, ...patch.participants };
  if (patch.reveals) next.reveals = { ...state.reveals, ...patch.reveals };
  return next;
}
