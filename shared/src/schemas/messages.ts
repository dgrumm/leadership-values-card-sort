import { z } from 'zod';
import { UuidSchema } from './common.js';
import { GameConfigSchema } from './config.js';
import { RevealSnapshotSchema, SessionStateSchema } from './session.js';

const intentId = { intentId: UuidSchema };
const participant = { participantId: UuidSchema };
const round = z.number().int().positive();

/**
 * Every intent a client can send. The rows of the intent-by-phase table
 * (protocol/intent-table.ts) are these types, with nudge and setTimer sharing a row.
 * `participantId` is filled in by the server from a verified token, never trusted from
 * the client; `isCreator` likewise comes only from a verified creator token.
 */
export const IntentSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('join'), ...intentId, name: z.string().trim().min(1).max(40), isCreator: z.boolean().optional() }),
  z.strictObject({ type: z.literal('rejoin'), ...intentId, ...participant }),
  z.strictObject({ type: z.literal('updateConfig'), ...intentId, ...participant, config: GameConfigSchema }),
  z.strictObject({ type: z.literal('startGame'), ...intentId, ...participant }),
  z.strictObject({
    type: z.literal('reportProgress'),
    ...intentId,
    ...participant,
    round,
    sorted: z.number().int().nonnegative(),
    kept: z.number().int().nonnegative(),
    done: z.boolean(),
    total: z.number().int().nonnegative().optional(),
    seq: z.number().int().nonnegative().optional(),
  }),
  z.strictObject({ type: z.literal('reveal'), ...intentId, ...participant, round, snapshot: RevealSnapshotSchema }),
  z.strictObject({ type: z.literal('unreveal'), ...intentId, ...participant, round }),
  z.strictObject({ type: z.literal('nudge'), ...intentId, ...participant, text: z.string().min(1).max(200) }),
  z.strictObject({ type: z.literal('setTimer'), ...intentId, ...participant, seconds: z.union([z.number().int().positive().max(3600), z.null()]) }),
  z.strictObject({ type: z.literal('openRound'), ...intentId, ...participant, round }),
  z.strictObject({ type: z.literal('setSpotlight'), ...intentId, ...participant, target: z.union([UuidSchema, z.null()]) }),
  z.strictObject({ type: z.literal('conclude'), ...intentId, ...participant }),
]);
export type Intent = z.infer<typeof IntentSchema>;
export type IntentType = Intent['type'];

/**
 * What a client sends over the socket: an intent plus its credentials, or a request for a
 * full snapshot when it has missed an update. The server strips the credentials, verifies
 * them, and fills in participantId / isCreator itself.
 */
export const ClientMessageSchema = z.union([
  z.strictObject({ type: z.literal('resync') }),
  /** A heartbeat: the server answers with its version, so a client that missed the last update can tell. */
  z.strictObject({ type: z.literal('ping') }),
  z.looseObject({ type: z.string(), token: z.string().optional(), creatorToken: z.string().optional() }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/**
 * The session as devices see it: everything but the server's own bookkeeping (the recent
 * actions and joins it keeps to spot replays), which devices never read (N14).
 */
export const DeviceStateSchema = SessionStateSchema.omit({ processedIntents: true, processedJoins: true });
export type DeviceState = z.infer<typeof DeviceStateSchema>;

/** The release the server runs, so a page running another one can say so (N12). */
const build = { build: z.string().min(1).optional() };

/** Everything the server sends. `state` and `patch` carry the session version. */
export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('welcome'), participantId: UuidSchema, participantToken: z.string().min(1), ...build }),
  z.strictObject({ type: z.literal('state'), version: z.number().int().nonnegative(), state: DeviceStateSchema, ...build }),
  z.strictObject({ type: z.literal('patch'), version: z.number().int().positive(), patch: DeviceStateSchema.partial() }),
  z.strictObject({ type: z.literal('nudge'), text: z.string().min(1) }),
  z.strictObject({ type: z.literal('pong'), version: z.number().int().nonnegative(), ...build }),
  z.strictObject({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
/** Events the reducer emits; the server stamps versions on state/patch before sending. */
export type Event =
  | { type: 'state'; state: SessionState }
  | { type: 'patch'; patch: Partial<SessionState> }
  | { type: 'nudge'; text: string };
type SessionState = z.infer<typeof SessionStateSchema>;
