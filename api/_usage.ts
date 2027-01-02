import { createClient } from '@supabase/supabase-js';

/* The price book and the meter — the only place dollars are known.
 *
 *  Prices read off Google's own pages on 2026-12-16:
 *    - ai.google.dev/gemini-api/docs/pricing      (models, per 1M tokens)
 *    - cloud.google.com/text-to-speech/pricing    (Chirp 3: HD, per 1M chars)
 *  The figures are list price on the paid tier, per 1,000,000 tokens unless a
 *  row says otherwise, and they are the only copy in this repository. Nothing
 *  this module or any endpoint it feeds ever sends a dollar amount to the
 *  browser: api/usage.ts answers `{ usedPct, refillsAt }` and the client
 *  (src/usage.ts) draws a percentage plus the refill date.
 *
 *  One rate is dated, and that is not decoration: gemini-3.8-flash's price
 *  doubles on 2027-01-01, so a call made in December and a call made in January
 *  are not priced alike. Each model carries a small list of rows and the newest
 *  row whose `from` day is on or before the call's day (UTC) wins. The day
 *  comes from the call's own timestamp, so editing the table on the first of a
 *  month cannot rewrite what earlier calls cost.
 *
 *  Search is billed per grounded request, not per query inside it. Google's
 *  free pool is per billing account, shared by every user of this app: on the
 *  3.x models 5,000 requests a month are free and each later one costs $14 per
 *  1,000 ($0.014); on 2.5 models 1,500 a day are free and each later one is $35
 *  per 1,000. recordUsage() counts the whole account's searches for the current
 *  pool (ai_usage_search_count, service key only) and prices this call's search
 *  only once the pool is used up — so the sum of every user's cost_usd stays
 *  equal to what Google will bill, instead of charging somebody for a free
 *  request. Two turns finishing in the same instant can each see the last free
 *  slot; the overshoot is one search, less than two cents, and is not worth a
 *  lock on the hot path.
 */

/** The allowance: two dollars of AI spend a month per signed-in person. Server
 *  only — the meter endpoint reports what share of it is used, never the dollar
 *  figure. */
export const FREE_ALLOWANCE_USD = 2;

interface TokenRate {
  /** First day this row prices, YYYY-MM-DD (UTC). */
  from: string;
  /** Dollars per 1M input tokens. */
  input: number;
  /** Dollars per 1M output tokens — text and thinking alike. */
  output: number;
  /** Dollars per 1M cached input tokens (a cache hit on the prompt). */
  cached: number;
  /** Dollars per 1M image output tokens, on the one model that bills image
   *  tokens apart from text. Absent means `output` covers all of them. */
  imageOutput?: number;
}

interface SpeakRate {
  from: string;
  /** Dollars per 1M characters sent to speech. */
  perMillionChars: number;
}

interface SearchRule {
  /** Free grounded requests per pool, for the whole account. */
  free: number;
  /** How long a pool lasts before it starts over. */
  per: 'month' | 'day';
  /** Dollars per 1,000 billable grounded requests. */
  perThousand: number;
}

interface SearchRate {
  /** Which models this rule prices. */
  models: RegExp;
  rule: SearchRule;
}


export const PRICES: {
  models: Record<string, TokenRate[]>;
  speak: Record<string, SpeakRate[]>;
  search: SearchRate[];
} = {
  models: {
    /* Auto (cheapest). Read 2026-12-16: $0.10 in, $0.40 out, $0.01 cached. */
    'gemini-2.5-flash-lite': [{ from: '2026-12-16', input: 0.1, output: 0.4, cached: 0.01 }],
    /* Fast. Read 2026-12-16: $0.30 in, $2.50 out, $0.03 cached. */
    'gemini-3.5-flash-lite': [{ from: '2026-12-16', input: 0.3, output: 2.5, cached: 0.03 }],
    /* Best. Read 2026-12-16: $0.75 in, $3.75 out, $0.075 cached — and the page
       says that price holds through December 31, 2026 and doubles on
       2027-01-01. */
    'gemini-3.8-flash': [
      { from: '2026-12-16', input: 0.75, output: 3.75, cached: 0.075 },
      { from: '2027-01-01', input: 1.5, output: 7.5, cached: 0.15 },
    ],
    /* Images. Read 2026-12-16: $0.25 in per 1M tokens; output is $30 per 1M
       image tokens (about 3.4 cents for a 1K image) and $1.50 per 1M text
       tokens. The cached row is this file's own estimate for a cached prompt on
       this model and is not read off the page. */
    'gemini-3.1-flash-lite-image': [
      { from: '2026-12-16', input: 0.25, output: 1.5, cached: 0.025, imageOutput: 30 },
    ],
  },
  speak: {
    /* Chirp 3: HD. Read 2026-12-16: $30 per 1M characters (~$0.00003 a
       character). Billed on the text sent, not on the seconds returned. */
    'chirp3-hd': [{ from: '2026-12-16', perMillionChars: 30 }],
  },
  search: [
    /* 3.x: 5,000 grounded requests free per month (shared across all Gemini 3
       and newer models), then $14 per 1,000. Google also caps these at 1,500
       requests a day; that cap refuses requests, it does not price them. */
    { models: /^gemini-3\./, rule: { free: 5000, per: 'month', perThousand: 14 } },
    /* 2.5: free tier is per day, 1,500 grounded prompts (shared), then $35 per
       1,000. */
    { models: /^gemini-2\.5-/, rule: { free: 1500, per: 'day', perThousand: 35 } },
  ],
};

/** The newest dated row on or before `day`, or null when the table has none. */
function rateOn<T extends { from: string }>(rows: T[] | undefined, day: string): T | null {
  let best: T | null = null;
  for (const row of rows ?? []) {
    if (row.from <= day && (!best || row.from > best.from)) best = row;
  }
  return best;
}

/** What one call measured, in Google's own numbers. */
export interface Measured {
  /** Model id as sent to Google ('gemini-3.8-flash', 'chirp3-hd', ...). */
  model: string;
  inputTokens?: number;
  /** All output tokens, thinking included. */
  outputTokens?: number;
  /** The part of outputTokens that are image tokens (image model only). */
  imageTokens?: number;
  cachedTokens?: number;
  /** Characters sent to text-to-speech (speak only). */
  audioChars?: number;
  /** Grounded web searches Google performed for this call (0 or 1). */
  searches?: number;
}

const count = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);
const perMillion = (n: number, price: number): number => (n / 1_000_000) * price;

/** What one call cost in dollars. Pure: same inputs, same answer, no I/O — the
 *  part checks/usage.mjs runs, and it throws rather than guess when a model has
 *  no price (recordUsage catches that so a reply is never lost over a price
 *  row). `freeSearches` is how many of this call's searches still fit in the
 *  account's free pool. */
export function callCost(m: Measured, at: Date, freeSearches = 0): number {
  const day = at.toISOString().slice(0, 10);
  let usd = 0;

  const input = count(m.inputTokens);
  const output = count(m.outputTokens);
  /* A cached token is a prompt token Google already held: it is counted in the
     prompt total, billed at the cached rate instead of the input rate, and so
     must not be charged twice. Image tokens are part of the output total and
     are billed apart. */
  const cached = Math.min(count(m.cachedTokens), input);
  const image = Math.min(count(m.imageTokens), output);
  if (input || output) {
    const rate = rateOn(PRICES.models[m.model], day);
    if (!rate) throw new Error(`No price for model ${m.model}`);
    usd +=
      perMillion(input - cached, rate.input) +
      perMillion(cached, rate.cached) +
      perMillion(output - image, rate.output) +
      perMillion(image, rate.imageOutput ?? rate.output);
  }

  const chars = count(m.audioChars);
  if (chars) {
    const speak = rateOn(PRICES.speak[m.model], day);
    if (!speak) throw new Error(`No speech price for voice ${m.model}`);
    usd += perMillion(chars, speak.perMillionChars);
  }

  const searches = count(m.searches);
  if (searches) {
    const rule = searchRule(m.model);
    if (!rule) throw new Error(`No search price for model ${m.model}`);
    const billable = Math.max(0, searches - count(freeSearches));
    usd += (billable * rule.perThousand) / 1000;
  }

  return usd;
}

/** Google's free-search pool for this model, or null when the model has no
 *  search price (image, speech). */
export function searchRule(model: string): SearchRule | null {
  return PRICES.search.find((s) => s.models.test(model))?.rule ?? null;
}

/** The instant the current free-search pool began (UTC). */
export function searchPoolStart(model: string, at: Date): Date | null {
  const rule = searchRule(model);
  if (!rule) return null;
  if (rule.per === 'month') return monthStart(at);
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/** Midnight UTC on the first of `at`'s month — when the allowance starts over. */
export function monthStart(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
}

/** Midnight UTC on the first of the next month — the refill. */
export function nextMonthStart(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
}

/** What the browser is told: a percentage and the refill moment. Nothing else
 *  goes in this object — no dollar figure, no allowance. */
export interface UsageMeter {
  usedPct: number;
  refillsAt: string;
}

export function meterView(spentUsd: number, at: Date): UsageMeter {
  const ratio = FREE_ALLOWANCE_USD > 0 ? spentUsd / FREE_ALLOWANCE_USD : 1;
  return {
    usedPct: Math.min(100, Math.max(0, Math.round(ratio * 100))),
    refillsAt: nextMonthStart(at).toISOString(),
  };
}


/* ── The database side (service role only) ───────────────────────────────── */

/** The service client. SUPABASE_SERVICE_ROLE_KEY is a server-only secret: it
 *  bypasses row-level security, which is the point — nobody else can read or
 *  write public.ai_usage at all (supabase/002_usage.sql). It must never be
 *  given a VITE_ prefix or sent anywhere. */
function service() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Usage storage is not configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function rpcNumber(fn: string, args: Record<string, unknown>): Promise<number> {
  const { data, error } = await service().rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  const n = Number(data);
  if (!Number.isFinite(n)) throw new Error(`${fn}: unexpected answer`);
  return n;
}

/** One person's spend this month, in dollars. Throws when it cannot be read —
 *  the caller decides whether that stops the request. */
export async function monthSpend(userId: string, at = new Date()): Promise<number> {
  return rpcNumber('ai_usage_month_cost', { p_user: userId, p_since: monthStart(at).toISOString() });
}

/** Every search the whole account has made since `since`. */
export async function searchesSince(since: Date): Promise<number> {
  return rpcNumber('ai_usage_search_count', { p_since: since.toISOString() });
}

/** The endpoint's whole answer. */
export async function meter(userId: string, at = new Date()): Promise<UsageMeter> {
  return meterView(await monthSpend(userId, at), at);
}

export interface UsageEntry extends Measured {
  /** 'chat' | 'chatStream' | 'speak' | 'generateImage' | 'transcribe'. */
  action: string;
  images?: number;
}

const whole = (n: unknown): number => Math.max(0, Math.floor(count(n)));

/** Write one row for one call that succeeded.
 *
 *  Never throws and never blocks a reply: the person already has their answer,
 *  and a receipts table that is behind today is a bill to reconcile, not a
 *  reason to fail the turn. Every failure is logged instead, with a sentence
 *  the function log can be read for. */
export async function recordUsage(userId: string, entry: UsageEntry): Promise<void> {
  try {
    const at = new Date();
    const searches = whole(entry.searches);

    /* How many of this call's searches fit in what is left of the free pool —
       counted across the whole account, since the pool is Google's, not one
       person's. If the count cannot be read, assume none are free: over-billing
       by a cent is the safe side of an unknown, and it is logged. */
    let freeSearches = 0;
    if (searches > 0) {
      const rule = searchRule(entry.model);
      const since = searchPoolStart(entry.model, at);
      if (rule && since) {
        try {
          freeSearches = Math.max(0, rule.free - (await searchesSince(since)));
        } catch (e) {
          console.error('Usage: free-search count failed, pricing this search:', e instanceof Error ? e.message : e);
        }
      }
    }

    const cost = callCost({ ...entry, searches }, at, freeSearches);
    const { error } = await service()
      .from('ai_usage')
      .insert({
        user_id: userId,
        action: entry.action,
        model: entry.model,
        input_tokens: whole(entry.inputTokens),
        output_tokens: whole(entry.outputTokens),
        cached_tokens: whole(entry.cachedTokens),
        images: whole(entry.images),
        audio_chars: whole(entry.audioChars),
        searches,
        cost_usd: Math.round(cost * 1e6) / 1e6,
      });
    if (error) console.error('Usage row not saved:', error.message);
  } catch (e) {
    console.error('Usage row not saved:', e instanceof Error ? e.message : e);
  }
}

