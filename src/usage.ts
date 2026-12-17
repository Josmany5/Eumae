import { useSyncExternalStore } from 'react';
import { accessToken } from './auth';
import { createStore, onStoreWrite } from './storage';

/* The meter, as the browser knows it: a percentage and a refill date.
 *
 *  Everything this module holds came from GET /api/usage (api/usage.ts), which
 *  answers `{ usedPct, refillsAt }` and nothing else. There is no dollar figure
 *  anywhere in the client, by rule — and the table behind the meter is not
 *  readable with the public key at all (supabase/002_usage.sql), so the rule
 *  does not rest on this file's good manners.
 *
 *  A null snapshot means "not read yet" — the screen says nothing rather than
 *  draw a 0% it cannot vouch for. A failed read keeps whatever was last known
 *  and says nothing: the meter is a courtesy, and the server is the one that
 *  actually enforces the allowance (api/ai.ts answers 429 usage_exhausted).
 */

export interface UsageMeter {
  usedPct: number;
  refillsAt: string;
}

let current: UsageMeter | null = null;
let inFlight: Promise<UsageMeter | null> | null = null;
const listeners = new Set<() => void>();

function tell(): void {
  for (const fn of [...listeners]) fn();
}

/** The last meter read, or null when nothing has been read yet. Also the
 *  server-render snapshot (§5 mounts Settings without a DOM). */
export function usageMeter(): UsageMeter | null {
  return current;
}

export function subscribeUsage(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Ask the server for the meter. One request at a time; a second caller while
 *  one is out shares its answer. Never throws: a signed-out browser, an offline
 *  device or a 503 all come back as the last known value (possibly null). */
export async function refreshUsage(): Promise<UsageMeter | null> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const token = await accessToken();
      if (!token) return current;
      const response = await fetch('/api/usage', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return current;
      const body = (await response.json()) as Partial<UsageMeter> | null;
      if (!body || typeof body.usedPct !== 'number' || typeof body.refillsAt !== 'string') return current;
      const next: UsageMeter = {
        usedPct: Math.min(100, Math.max(0, Math.round(body.usedPct))),
        refillsAt: body.refillsAt,
      };
      const changed =
        !current || current.usedPct !== next.usedPct || current.refillsAt !== next.refillsAt;
      current = next;
      if (changed) tell();
      return next;
    } catch {
      return current;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export function useUsage(): UsageMeter | null {
  return useSyncExternalStore(subscribeUsage, usageMeter, usageMeter);
}

/* "Jan 1" — the refill date in three letters plus the day. UTC on purpose: the
   month really turns over at midnight UTC on the first (api/_usage.ts
   monthStart), so a local-timezone format would say "Dec 31" to somebody whose
   usage is still running. */
const REFILL_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function refillLabel(iso: string): string {
  const at = new Date(iso);
  return Number.isFinite(at.getTime()) ? REFILL_DAY.format(at) : '';
}

/* The personal warning line, 0 = off. Saved on this device only, like the other
   settings (localStorage, `eumae:` prefix): it will follow the person to a
   second device when settings move to their account, and until then Settings
   says so in the row. 0 is off; anything else is the percentage to warn at. */
export const USAGE_WARN_KEY = 'eumae:usageWarn';

export const usageWarn = createStore<number>(USAGE_WARN_KEY, {
  seed: () => 0,
  normalize: (raw) => {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
    const n = Math.round(raw);
    return n >= 10 && n <= 100 ? n : 0;
  },
});

export function useUsageWarn(): number {
  return useSyncExternalStore(
    (fn) => onStoreWrite((key) => (key === USAGE_WARN_KEY ? fn() : undefined)),
    () => usageWarn.read(),
    () => 0,
  );
}
