import { CLASS_LIST_CHANGED } from '@school-mgmt/shared';
import type { OutboxEntry } from './db';

/*
 * When to try again. Two kinds of failure are treated differently (docs/decisions/0002):
 * - no signal or a server fault: keep the change and try again forever, waiting longer each time;
 * - the server says no (not allowed, invalid, gone): try 3 times over about a minute, in case it
 *   was a passing problem, then undo the change on the phone and say why.
 */

/** The server must refuse a change this many times before it is undone on the phone. */
export const MAX_REFUSALS = 3;
/** The least time between tries of a refused change, so 3 tries take about a minute. */
export const REFUSAL_GAP_MS = 25_000;

/** Whether a change should go in this upload (a refused one waits out the gap first). */
export function readyToSend(entry: OutboxEntry, now: number): boolean {
  return entry.lastRefusedAt === null || now - entry.lastRefusedAt >= REFUSAL_GAP_MS;
}

/** Refusals that waiting can't cure: the person has to look again. */
const FINAL_CODES: ReadonlySet<string> = new Set([CLASS_LIST_CHANGED]);

/** Records one more refusal, and whether it is time to give up and undo the change. */
export function afterRefusal(
  entry: OutboxEntry,
  now: number,
  code: string,
): { entry: OutboxEntry; giveUp: boolean } {
  const refusals = entry.refusals + 1;
  return {
    entry: { ...entry, refusals, lastRefusedAt: now },
    giveUp: refusals >= MAX_REFUSALS || FINAL_CODES.has(code),
  };
}

const FIRST_WAIT_MS = 5_000;
const LONGEST_WAIT_MS = 5 * 60_000;

/** How long to wait after this many failed attempts in a row (no signal or server fault). */
export function backoffMs(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(FIRST_WAIT_MS * 2 ** (failures - 1), LONGEST_WAIT_MS);
}
