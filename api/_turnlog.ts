import { createClient } from '@supabase/supabase-js';

/* Eumae's log — one row per chat turn, for the owner only (2026-12-24).
 *
 *  Why it exists: when a tool turn goes wrong, the person sees one red row or
 *  "No reply came back" and nothing else. What actually happened — which tool
 *  the model called, with what, what the app said back, the exact words Google
 *  answered with when it refused — went to the Vercel function log, if
 *  anywhere, and nobody reads that from a phone. This keeps it, per turn, in
 *  public.turn_log (supabase/004_turn_log.sql), and Settings → Logs shows the
 *  account its own rows with a Copy button for pasting into a chat.
 *
 *  Who gets logged: only the accounts on LOG_EMAILS (a comma list in the
 *  server's environment), the owner's own address when it is unset. Everybody
 *  else's turns are never written: their messages are theirs.
 *
 *  What is never written: keys or tokens. Google puts the key in the URL, not
 *  in its error bodies, but every text that goes in is passed through redact()
 *  anyway, so a key that turns up in some error one day is cut, not stored.
 *
 *  Writing must never cost the person their reply: write() swallows every
 *  failure and gives up after 2 seconds. */

/** The owner's address — who is logged when LOG_EMAILS is not set. */
const DEFAULT_LOG_EMAILS = 'josmanyjuvier@gmail.com';

/** How long the row write may hold the reply up. */
const WRITE_CAP_MS = 2000;

/* The caps, so one huge turn can't make a huge row. */
export const CAP = { message: 2000, text: 300, args: 2000, result: 1000, error: 4000 };

/** Whether this account's turns are logged. */
export function shouldLog(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = (process.env.LOG_EMAILS ?? DEFAULT_LOG_EMAILS)
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

/** Cut anything that looks like a key or token, then cap the length. */
export function redact(text: string, cap: number): string {
  const clean = String(text)
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key removed]')
    .replace(/([?&](?:key|access_token|token)=)[^&\s"']+/gi, '$1[removed]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{16,}/g, '$1[removed]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[token removed]');
  return clean.length > cap ? `${clean.slice(0, cap)}… [cut, ${clean.length} chars]` : clean;
}

/** JSON, redacted and capped — for a call's arguments or the app's answer. */
export function capJson(value: unknown, cap: number): string {
  let s: string;
  try {
    s = JSON.stringify(value) ?? String(value);
  } catch {
    s = String(value);
  }
  return redact(s, cap);
}

/** One function call in one round, as the log keeps it. */
export interface LoggedCall {
  tool: string;
  /** The model's arguments, as JSON text. */
  args: string;
  /** ok: the app ran or staged it. refused: the app said no and told the
   *  model why. threw: the code itself broke. */
  result: 'ok' | 'refused' | 'threw';
  /** Exactly what went back to the model (for ok, the start of it). */
  said: string;
  ms: number;
}

/** One round: one ask to Google and what came of it. */
export interface LoggedRound {
  /** The start of the model's own words in this round. */
  text: string;
  /** Google's finishReason (STOP, MAX_TOKENS, MALFORMED_FUNCTION_CALL …), '' when none came. */
  finish: string;
  ms: number;
  calls: LoggedCall[];
  /** On the last round only: the plan card's lines, when the turn staged one. */
  card?: string[];
}

/** Everything one turn collects on its way. */
export interface TurnTrace {
  started: number;
  message: string;
  model: string;
  threadId?: string;
  rounds: LoggedRound[];
  /** The exact upstream failure (HTTP status and Google's body), when there was one. */
  error?: string;
  searched: boolean;
  /** Set when the loop ended on its own sentence. */
  ended?: 'slow' | 'too_many_rounds';
}

/** A fresh trace for a turn. The "(Reply in English.)" nudge the app adds to
 *  every message is taken off, so the log shows what the person typed. */
export function newTrace(message: string, model: string, threadId?: string): TurnTrace {
  return {
    started: Date.now(),
    message: String(message ?? '').replace(/\n\n\(Reply in [^)]{1,40}\.\)\s*$/, ''),
    model,
    ...(threadId ? { threadId } : {}),
    rounds: [],
    searched: false,
  };
}

/** One call, from the outcome the dispatcher gave back. */
export function loggedCall(
  name: string,
  args: unknown,
  outcome: { ok: boolean; response: Record<string, unknown> } | null,
  ms: number,
  thrown?: string,
): LoggedCall {
  if (thrown !== undefined || !outcome) {
    return { tool: name, args: capJson(args, CAP.args), result: 'threw', said: redact(thrown ?? 'no outcome', CAP.result), ms };
  }
  if (outcome.ok) {
    return { tool: name, args: capJson(args, CAP.args), result: 'ok', said: capJson(outcome.response, CAP.text), ms };
  }
  const err = typeof outcome.response?.error === 'string' ? outcome.response.error : capJson(outcome.response, CAP.result);
  return { tool: name, args: capJson(args, CAP.args), result: 'refused', said: redact(err, CAP.result), ms };
}

export interface TurnEnd {
  /** The reply text, as the person got it. */
  text: string;
  /** The sentence the person was shown as the error, if any. */
  shown?: string | null;
  /** Whether a plan card was staged or changed. */
  card: boolean;
}

/** Which way the turn ended, in one word. The order matters: a broken turn is
 *  'error' even if it staged something first. */
export function outcomeOf(trace: TurnTrace, end: TurnEnd): string {
  if (end.shown || trace.error) return 'error';
  if (trace.ended) return trace.ended;
  if (!end.text.trim() && !end.card) return 'empty';
  if (end.card) return 'card';
  if (trace.rounds.some((r) => r.calls.some((c) => c.result !== 'ok'))) return 'refused';
  return 'ok';
}

/** The row, exactly as it goes into public.turn_log. Pure, so the check can
 *  hold its caps and redaction without a database. */
export function buildRow(userId: string, trace: TurnTrace, end: TurnEnd) {
  const err = [trace.error, end.shown && end.shown !== trace.error ? `Shown to the person: ${end.shown}` : '']
    .filter(Boolean)
    .join('\n');
  return {
    user_id: userId,
    thread_id: trace.threadId ?? null,
    model: trace.model,
    message: redact(trace.message, CAP.message),
    outcome: outcomeOf(trace, end),
    seconds: Math.round((Date.now() - trace.started) / 100) / 10,
    rounds: trace.rounds.length,
    steps: trace.rounds.map((r) => ({
      text: redact(r.text, CAP.text),
      finish: r.finish,
      ms: r.ms,
      calls: r.calls,
      ...(r.card ? { card: r.card.map((l) => redact(l, CAP.text)) } : {}),
    })),
    error: err ? redact(err, CAP.error) : null,
    search_used: trace.searched,
  };
}

/* The service client, as api/_usage.ts makes it: the table takes no writes
   from anybody the browser can be (004_turn_log.sql). */
function service() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Turn log storage is not configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Write the turn's row. Never throws, and never waits more than 2 seconds:
 *  the person's reply matters more than the log. */
export async function writeTurnLog(userId: string, trace: TurnTrace, end: TurnEnd): Promise<void> {
  try {
    const row = buildRow(userId, trace, end);
    const insert = Promise.resolve(service().from('turn_log').insert(row)).then((r: { error?: { message?: string } | null }) => {
      if (r?.error) console.error('Turn log row not saved:', r.error.message);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        console.error('Turn log row: gave up after 2 s');
        resolve();
      }, WRITE_CAP_MS);
    });
    await Promise.race([insert, cap]);
    if (timer) clearTimeout(timer);
  } catch (e) {
    console.error('Turn log row not saved:', e instanceof Error ? e.message : e);
  }
}
