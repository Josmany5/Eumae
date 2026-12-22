/* "What time is it" for code shared by the browser and the server (Dec 21, 2026).
 *  In the browser it is the device's own clock. On the server, api/_tools/clock.ts
 *  plugs in the person's clock for the turn, since the server runs on UTC and
 *  after 7 PM in New York its own day is already tomorrow. */

let resolver: (() => Date | undefined) | null = null;

/** The server's one door (api/_tools/clock.ts). */
export function setNowResolver(fn: () => Date | undefined): void {
  resolver = fn;
}

/** The person's now: the plugged-in clock when there is one, else the device's. */
export function appNow(): Date {
  const n = resolver?.();
  return n ? new Date(n.getTime()) : new Date();
}
