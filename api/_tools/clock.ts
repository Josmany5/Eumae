import { AsyncLocalStorage } from 'node:async_hooks';
import { setNowResolver } from '../../src/clock.js';

/* The person's clock for the code that runs inside one turn (Dec 21, 2026).
 *
 *  The server runs on UTC, so after 7 PM in New York its own "today" is already
 *  tomorrow. Dates were fixed first (dispatcher's `now`), but the plan card's
 *  words ("Today", "Tomorrow"), get_overview's today/tomorrow lists and
 *  "overdue" still read the server's clock — so "tomorrow" saved Dec 22 and the
 *  card called it Today. Everything that asks "what day is it" inside a turn
 *  asks personNow() instead. Per request via AsyncLocalStorage, like the
 *  storage scope (api/_scope.ts): two people's turns can share one process. */

const als = new AsyncLocalStorage<Date>();

/* Shared code (src/due.ts: overdue, event days, attendance) asks src/clock.ts;
   on the server that answers with this turn's person clock. */
setNowResolver(() => als.getStore());

/** Runs `fn` with the person's own clock in force (or as-is when none was sent). */
export function withPersonClock<T>(now: Date | undefined, fn: () => T): T {
  return now ? als.run(now, fn) : fn();
}

/** The person's now inside withPersonClock; the server's clock outside it. */
export function personNow(): Date {
  const n = als.getStore();
  return n ? new Date(n.getTime()) : new Date();
}
