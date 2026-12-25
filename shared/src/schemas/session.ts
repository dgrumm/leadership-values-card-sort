import { z } from 'zod';
import { GameConfigSchema } from './config.js';
import { UuidSchema } from './common.js';

/**
 * A reveal stores deck indices, never card text, so a full session (12 people, 100 cards)
 * stays far inside one Durable Object storage value.
 */
export const RevealSnapshotSchema = z.object({
  cards: z.array(z.number().int().nonnegative()),
  ranked: z.boolean(),
  revealedAt: z.number(),
});
export type RevealSnapshot = z.infer<typeof RevealSnapshotSchema>;

export const ProgressSchema = z.object({
  round: z.number().int().positive(),
  sorted: z.number().int().nonnegative(),
  kept: z.number().int().nonnegative(),
  done: z.boolean(),
  /** Cards in this round, so the facilitator sees "12 of 40 sorted". */
  total: z.number().int().nonnegative().optional(),
  /** The device's own counter: a report older than the last one applied is ignored (R4). */
  seq: z.number().int().nonnegative().optional(),
});
export type Progress = z.infer<typeof ProgressSchema>;

export const ParticipantSchema = z.object({
  name: z.string().min(1).max(40),
  avatarHue: z.number(),
  role: z.enum(['facilitator', 'participant']),
  connected: z.boolean(),
  progress: ProgressSchema,
});
export type Participant = z.infer<typeof ParticipantSchema>;

/** Session phases, in order. `expired` is terminal: the alarm wipes everything but this. */
export const SESSION_PHASES = ['lobby', 'active', 'concluded', 'expired'] as const;
export const SessionPhaseSchema = z.enum(SESSION_PHASES);
export type SessionPhase = z.infer<typeof SessionPhaseSchema>;

/** Bounded LRU cap enforced by the reducer, not the schema. */
export const PROCESSED_INTENTS_CAP = 64;

export const TimerSchema = z.union([z.object({ endsAt: z.number() }), z.null()]);

export const SessionStateSchema = z.object({
  code: z.string().regex(/^[A-Z0-9]{6}$/),
  /** Bumped on every accepted change. Clients apply a patch only when it is the next version. */
  version: z.number().int().nonnegative(),
  config: GameConfigSchema,
  phase: SessionPhaseSchema,
  participants: z.record(UuidSchema, ParticipantSchema),
  reveals: z.record(UuidSchema, z.record(z.coerce.number().int().positive(), RevealSnapshotSchema)),
  spotlight: z.union([UuidSchema, z.null()]),
  /** Facilitated games only: the highest round the facilitator has opened. */
  openRound: z.number().int().positive(),
  timer: TimerSchema,
  processedIntents: z.record(UuidSchema, z.array(z.string())),
  processedJoins: z.record(UuidSchema, UuidSchema),
});
export type SessionState = z.infer<typeof SessionStateSchema>;
