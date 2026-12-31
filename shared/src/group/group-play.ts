import type { Participant } from '../schemas/session.js';
import type { SoloGame } from '../solo/solo-game.js';

/**
 * Slice 2: a group game is the same sort as solo play, on each player's own device (tenet 6).
 * Only counts leave the device: what round, how many sorted of how many, how many kept.
 */
export interface ProgressReport {
  round: number;
  sorted: number;
  kept: number;
  total: number;
  done: boolean;
}

export function progressOf(game: SoloGame): ProgressReport {
  const total = game.queue.length + game.kept.length + game.cut.length + game.trimmed.length;
  const sorted = game.step === 'sorting' ? game.kept.length + game.cut.length : total;
  const kept = game.step === 'ranking' || game.step === 'done' ? game.ranking.length : game.kept.length;
  return { round: game.round, sorted, kept, total, done: game.step === 'done' };
}

/** True when the server already shows this device's latest report. */
export function progressMatches(server: Participant['progress'] | undefined, mine: ProgressReport): boolean {
  if (!server) return false;
  return server.round === mine.round && server.sorted === mine.sorted && server.kept === mine.kept && server.done === mine.done && server.total === mine.total;
}

/**
 * Names are labels, not identity (tenet: identity is opaque). Two people may share a name, so
 * the second "Sam" to join reads "Sam (2)" on every screen. Order is join order, which every
 * client sees the same way because the server's roster keeps insertion order.
 */
export function displayNames(participants: Record<string, Pick<Participant, 'name'>>): Record<string, string> {
  const seen = new Map<string, number>();
  const out: Record<string, string> = {};
  for (const [id, p] of Object.entries(participants)) {
    const n = (seen.get(p.name) ?? 0) + 1;
    seen.set(p.name, n);
    out[id] = n === 1 ? p.name : `${p.name} (${n})`;
  }
  return out;
}
