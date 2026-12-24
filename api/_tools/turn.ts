import { withPersonClock } from './clock.js';
import { FREE_ALLOWANCE_USD, monthSpend, nextMonthStart, recordUsage } from '../_usage.js';
import { currentScope } from '../../src/storage.js';
import { markBusyChat } from '../../src/threads.js';
import { dispatch, newPlan, continuePlan, type CallOutcome } from './dispatcher.js';
import { loadOpenPlan, insertPlan, updatePlanSteps, claimPlan } from './plans.js';
import { fillScope, loadRows } from './rows.js';
import { humanTimes } from './registry.js';
import { cardLines, newPlanId, type EumaeStep, type Opened, type Plan } from '../../src/eumae/plan.js';
import { loggedCall, writeTurnLog, type LoggedCall, type TurnTrace } from '../_turnlog.js';

/* One Eumae turn, with tools, run on the server (S6).
 *
 *  Until S6 the browser ran this loop: it posted once a round, relayed the
 *  model's tool calls, ran them against the device's copy of the app and sent
 *  the answers back — a result the server had to take on the browser's word.
 *  Now the rounds happen here: the caller's rows are loaded into this request's
 *  scope (rows.ts), every call is screened, checked and run by the same
 *  dispatcher the app shipped, reads answer from the caller's own rows, and
 *  writes are staged on a plan row in `plans` (plans.ts). The browser is told
 *  what happened in frames — text as it streams, then steps, the plan, an item
 *  to open — and never sends a tool result at all (api/ai.ts refuses `tail`).
 *
 *  Three limits, each ending honestly:
 *   - the round cap (6, as it was in the browser);
 *   - one usage row per round, and the month's allowance checked again before
 *     every round after the first — a turn that runs out mid-way stops with the
 *     same sentence the 429 carries;
 *   - a time budget for the whole turn. Past it the loop stops and says so in a
 *     plain sentence — the person keeps what was said and the plan so far. */

const MAX_ROUNDS = 6;

/** The most time one turn may spend asking the model round after round. The
 *  endpoint's own deadline is 50 s (api/ai.ts); this leaves room to close the
 *  stream with a sentence. AI_TURN_BUDGET_MS overrides it for checks. */
const TURN_BUDGET_MS = 40_000;

function turnBudgetMs(): number {
  const override = Number(process.env.AI_TURN_BUDGET_MS);
  return Number.isFinite(override) && override > 0 ? override : TURN_BUDGET_MS;
}

/** Said when the turn's time budget runs out (a plain sentence, never an error). */
export const SLOW_TURN = 'That took longer than I can hold a turn open. Ask me again and I’ll pick up where I left off.';
/** Said when the model asks for tools round after round and hits the cap. */
export const TOO_MANY_ROUNDS = 'I went around too many times on that one. Here is where I got to.';
/** The same sentence the 429 carries, for a turn that runs out mid-way. */
export const USAGE_EXHAUSTED = 'You’ve used all of this month’s AI usage.';
export const USAGE_UNCHECKED = 'Usage can’t be checked right now. Try again in a moment.';
export const PLAN_NOT_SAVED = 'The plan could not be saved. Nothing was changed; try again.';

/** Whether Google grounded an answer in a web search (api/_usage.ts prices it). */
export function searchRequests(grounding: unknown): number {
  const g = grounding as { webSearchQueries?: unknown; groundingChunks?: unknown } | null | undefined;
  if (!g || typeof g !== 'object') return 0;
  const used = (v: unknown) => Array.isArray(v) && v.length > 0;
  return used(g.webSearchQueries) || used(g.groundingChunks) ? 1 : 0;
}

export interface TurnInput {
  apiKey: string;
  modelId: string;
  /** The caller's own token: every read and write runs as them. */
  token: string;
  callerId: string;
  /** The composed system prompt for this turn (api/_prompts.ts). */
  prompt: string;
  /** The tools this turn was offered (api/_prompts.ts, toolsFor). */
  tools: Record<string, unknown>[];
  /** The Gemini body for one round, given the loop's own tool exchange. */
  buildBody: (tail: unknown[]) => Record<string, unknown>;
  /** The upstream failure sentence (api/ai.ts's UPSTREAM_ERROR). */
  upstream: string;
  action: 'chat' | 'chatStream';
  /** Everything the person typed in this thread, for the guess detector. */
  heard: string;
  /** The person's own clock (api/_state.ts clockOf), so dates resolve on
   *  their day, never the server's UTC one. */
  now?: Date;
  threadId?: string;
  /** The plan card the browser has open in this thread, if any. */
  planId?: string;
  signal?: AbortSignal;
  /** Present only for an account on the log list (api/_turnlog.ts): each round
   *  is noted on it and one row is written before the turn hands back. */
  trace?: TurnTrace;
  /** Each piece of reply text, already put in a human clock (humanTimes). */
  onText: (text: string) => void;
}

export interface TurnResult {
  ok: boolean;
  /** Everything said, as emitted. */
  text: string;
  error: string | null;
  code?: string;
  refillsAt?: string;
  /** Present only when the turn staged or changed a plan. */
  plan?: Plan;
  steps: EumaeStep[];
  open?: Opened;
  grounding?: unknown;
}


interface Call {
  name: string;
  args: Record<string, unknown>;
  sig?: string;
}

interface RoundOut {
  text: string;
  calls: Call[];
  usage?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
  grounding?: unknown;
  error?: string;
  /** For Eumae's log only: what exactly went wrong upstream (status and
   *  Google's own body), and how Google said the round ended. Neither ever
   *  reaches the person. */
  detail?: string;
  finish?: string;
}

/* One round: one Gemini stream, its text pieces handed to onPiece as they
 * arrive, its function calls and usage totals collected. Nothing is relayed to
 * the browser from here except text — the calls are answered here. */
async function streamRound(inp: TurnInput, tail: unknown[], onPiece: (piece: string) => void): Promise<RoundOut> {
  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${inp.modelId}:streamGenerateContent?alt=sse&key=${inp.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inp.buildBody(tail)),
        signal: inp.signal,
      },
    );
  } catch (e) {
    if (inp.signal?.aborted) {
      console.error('tool turn stopped at the deadline');
      return { text: '', calls: [], error: inp.upstream, detail: 'Stopped at the endpoint deadline before Google answered.' };
    }
    throw e;
  }
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    console.error('Gemini tool turn refused:', res.status, detail.slice(0, 500));
    return { text: '', calls: [], error: inp.upstream, detail: `HTTP ${res.status}: ${detail}` };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const out: RoundOut = { text: '', calls: [] };
  const handle = (payload: string) => {
    if (!payload || payload === '[DONE]') return;
    let chunk: {
      error?: unknown;
      candidates?: {
        content?: { parts?: { text?: string; thoughtSignature?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }[] };
        groundingMetadata?: unknown;
        finishReason?: string;
      }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
    };
    try {
      chunk = JSON.parse(payload);
    } catch {
      return;
    }
    if (chunk.error) {
      console.error('Gemini tool turn stream error:', JSON.stringify(chunk.error).slice(0, 500));
      out.error = inp.upstream;
      out.detail = `Stream error event: ${JSON.stringify(chunk.error)}`;
      return;
    }
    if (chunk.usageMetadata) out.usage = chunk.usageMetadata;
    const c = chunk.candidates?.[0];
    if (!c) return;
    if (c.groundingMetadata) out.grounding = c.groundingMetadata;
    if (typeof c.finishReason === 'string') out.finish = c.finishReason;
    for (const p of c.content?.parts || []) {
      if (typeof p?.text === 'string' && p.text) {
        out.text += p.text;
        onPiece(p.text);
      }
      const fc = p?.functionCall;
      if (fc && typeof fc.name === 'string') {
        out.calls.push({
          name: fc.name,
          args: fc.args && typeof fc.args === 'object' && !Array.isArray(fc.args) ? fc.args : {},
          ...(typeof p.thoughtSignature === 'string' ? { sig: p.thoughtSignature } : {}),
        });
      }
    }
  };
  const drain = () => {
    let idx: number;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const rawEvent = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const lines: string[] = [];
      for (const line of rawEvent.split('\n')) if (line.startsWith('data:')) lines.push(line.slice(5).trim());
      if (lines.length) handle(lines.join('\n'));
    }
  };
  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      buf += decoder.decode(step.value, { stream: true }).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      drain();
    }
    buf += decoder.decode().replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    drain();
    if (buf.trim()) handle(buf.trim());
  } catch (e) {
    if (inp.signal?.aborted) console.error('tool turn stopped at the deadline');
    else console.error('tool turn relay error:', e);
    out.error = inp.upstream;
    out.detail = inp.signal?.aborted
      ? 'Stopped at the endpoint deadline while Google was still answering.'
      : `Relay error: ${e instanceof Error ? e.message : String(e)}`;
  }
  return out;
}

const REFILL_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Load the caller's rows into this request's scope and make it strict (S6).
 *  Called before the prompt is composed, so the state block and the tools read
 *  the same rows: every kind the tools touch is filled, and a store nobody
 *  filled throws instead of seeding example rows (storage.ts). Throws
 *  RowsTooBigError past the 4 MB ceiling — before any stream has started. */
export async function prepareTurnRows(token: string, callerId: string): Promise<void> {
  const rows = await loadRows(token, callerId);
  fillScope(rows);
  currentScope().strict = true;
}


/** The whole loop for one Eumae turn. Never throws for a provider failure: the
 *  result says what happened, in sentences a person can read. It does throw
 *  RowsTooBigError when the account is past the load ceiling — the caller
 *  answers that before any stream has started. */
export async function runToolTurn(inp: TurnInput): Promise<TurnResult> {
  try {
    return await runRounds(inp);
  } catch (e) {
    /* The turn broke outright (a database read, a bug): the person gets the
       endpoint's 500, and the log still gets its row so the break is findable. */
    if (inp.trace) {
      inp.trace.error = inp.trace.error ?? `The server broke during the turn: ${e instanceof Error ? e.message : String(e)}`;
      await writeTurnLog(inp.callerId, inp.trace, { text: '', shown: 'Something went wrong on the server.', card: false });
    }
    throw e;
  }
}

async function runRounds(inp: TurnInput): Promise<TurnResult> {
  const started = Date.now();
  const trace = inp.trace;
  if (inp.threadId) markBusyChat(inp.threadId);

  const open = await loadOpenPlan(inp.token, inp.callerId, inp.planId, inp.threadId);
  const plan: Plan = open ? continuePlan(open) : newPlan();
  const beforeSteps = JSON.stringify(plan.steps);
  const steps: EumaeStep[] = [];
  const tail: { role: 'model' | 'user'; parts: Part[] }[] = [];

  let out = '';
  let openItem: Opened | undefined;
  let grounding: unknown = null;
  let error: string | null = null;
  let code: string | undefined;
  let refillsAt: string | undefined;
  let hitCap = true;

  let pending = '';
  let sep = false;
  const emitRaw = (text: string) => {
    if (!text) return;
    inp.onText(text);
    out += text;
  };
  /* Between rounds the old loop joined the replies with a blank line; do the
     same, lazily, only when the next round has something to say. */
  const onPiece = (piece: string) => {
    if (sep) {
      emitRaw('\n\n');
      sep = false;
    }
    pending += piece;
    /* Hold back the last unfinished word so a time split across two pieces
       ("19:" + "00") is still put in a human clock as one (humanTimes). */
    const cut = Math.max(pending.lastIndexOf(' '), pending.lastIndexOf('\n'));
    if (cut > 0) {
      const safe = humanTimes(pending.slice(0, cut + 1));
      pending = pending.slice(cut + 1);
      emitRaw(safe);
    }
  };
  const flushPending = () => {
    if (pending) {
      emitRaw(humanTimes(pending));
      pending = '';
    }
  };
  /* A sentence of our own — the turn's time ran out, the round cap was hit,
     the plan could not be saved. */
  const say = (sentence: string) => {
    flushPending();
    sep = false;
    if (out.trim()) emitRaw('\n\n');
    emitRaw(humanTimes(sentence));
  };


  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (inp.signal?.aborted) {
      error = inp.upstream;
      break;
    }
    if (round > 0 && Date.now() - started > turnBudgetMs()) {
      say(SLOW_TURN);
      hitCap = false;
      if (trace) trace.ended = 'slow';
      break;
    }
    if (round > 0) {
      /* The allowance again before another round spends more: a turn that
         crossed its $2 mid-way stops with the same sentence the 429 carries. */
      try {
        const spent = await monthSpend(inp.callerId);
        if (spent >= FREE_ALLOWANCE_USD) {
          error = `${USAGE_EXHAUSTED} It refills ${REFILL_DAY.format(nextMonthStart(new Date()))}.`;
          code = 'usage_exhausted';
          refillsAt = nextMonthStart(new Date()).toISOString();
          break;
        }
      } catch {
        error = USAGE_UNCHECKED;
        code = 'usage_unchecked';
        break;
      }
    }

    sep = out.trim().length > 0;
    const roundStarted = Date.now();
    const got = await streamRound(inp, tail, onPiece);
    flushPending();
    sep = false;
    /* The log's note of this round; its calls are added as they run below. */
    const logged: LoggedCall[] = [];
    if (trace) {
      trace.rounds.push({ text: got.text, finish: got.finish ?? '', ms: Date.now() - roundStarted, calls: logged });
      if (searchRequests(got.grounding) > 0) trace.searched = true;
      if (got.detail) trace.error = got.detail;
    }
    if (got.error) {
      error = got.error;
      break;
    }
    if (got.grounding) grounding = got.grounding;

    /* The bill, one row per round — the same rule as the plain paths: a round
       that succeeded, or one that broke after Google sent its totals. */
    if (got.usage || !got.error) {
      if (!got.usage) console.error('tool turn: Google sent no usage totals for a round; recorded as zero tokens');
      const t = got.usage || {};
      await recordUsage(inp.callerId, {
        action: inp.action,
        model: inp.modelId,
        inputTokens: t.promptTokenCount || 0,
        outputTokens: t.candidatesTokenCount || 0,
        cachedTokens: t.cachedContentTokenCount || 0,
        searches: searchRequests(got.grounding),
      });
    }

    if (!got.calls.length) {
      hitCap = false;
      break;
    }
    const outcomes: CallOutcome[] = [];
    for (const c of got.calls) {
      const callStarted = Date.now();
      try {
        const got1 = withPersonClock(inp.now, () => dispatch([{ name: c.name, args: c.args }], plan, inp.heard, inp.now));
        outcomes.push(...got1);
        if (trace) logged.push(loggedCall(c.name, c.args, got1[0] ?? null, Date.now() - callStarted));
      } catch (e) {
        const said = `That could not be run (${(e as Error)?.message ?? 'unknown error'}).`;
        outcomes.push({
          name: c.name,
          ok: false,
          response: { ok: false, error: said },
          label: `Couldn't use ${c.name.replace(/_/g, ' ')}`,
        });
        if (trace) logged.push(loggedCall(c.name, c.args, null, Date.now() - callStarted, said));
      }
    }
    for (const o of outcomes) {
      steps.push({ label: o.label, ok: o.ok });
      if (o.open) openItem = o.open;
    }
    /* What the model is told back is what the server itself ran — never text
       the browser sent, because the browser sends none (api/ai.ts refuses
       `tail`). */
    tail.push({
      role: 'model',
      parts: [
        ...(got.text ? [{ text: got.text }] : []),
        ...got.calls.map((c) => ({ functionCall: { name: c.name, args: c.args }, ...(c.sig ? { thoughtSignature: c.sig } : {}) })),
      ],
    });
    tail.push({ role: 'user', parts: outcomes.map((o) => ({ functionResponse: { name: o.name, response: o.response } })) });
  }
  if (hitCap && !error) {
    say(TOO_MANY_ROUNDS);
    if (trace) trace.ended = 'too_many_rounds';
  }


  /* The plan, saved: a changed card is written to `plans` before the browser
     is told about it, so Approve always has a row to decide. A card the person
     decided while this turn was answering is left decided; only this turn's
     fresh lines become a new card, as the browser's detachFresh did. */
  const changed = JSON.stringify(plan.steps) !== beforeSteps;
  let replyPlan: Plan | undefined;
  const now = new Date().toISOString();
  if (changed || open) {
    if (changed && plan.steps.length === 0) {
      if (open) {
        try {
          await claimPlan(inp.token, inp.callerId, plan.id, 'pending', { status: 'cancelled', decided_at: now, steps: [] });
        } catch (e) {
          console.error('Plan cancel-on-empty failed:', e instanceof Error ? e.message : e);
        }
        replyPlan = { ...plan, status: 'cancelled' };
      }
    } else if (changed) {
      if (open) {
        let kept = false;
        try {
          kept = await updatePlanSteps(inp.token, inp.callerId, plan.id, plan.steps);
        } catch (e) {
          console.error('Plan update failed:', e instanceof Error ? e.message : e);
        }
        if (kept) replyPlan = plan;
        else {
          const fresh = plan.steps.filter((st) => st.fresh);
          if (fresh.length) {
            const next: Plan = { id: newPlanId(), steps: fresh, status: 'pending' };
            try {
              await insertPlan(inp.token, inp.callerId, next, inp.threadId);
              replyPlan = next;
            } catch (e) {
              console.error('Plan insert failed:', e instanceof Error ? e.message : e);
              error = error ?? PLAN_NOT_SAVED;
            }
          } else {
            replyPlan = { ...plan, steps: [], status: 'cancelled' };
          }
        }
      } else {
        try {
          await insertPlan(inp.token, inp.callerId, plan, inp.threadId);
          replyPlan = plan;
        } catch (e) {
          console.error('Plan insert failed:', e instanceof Error ? e.message : e);
          error = error ?? PLAN_NOT_SAVED;
          replyPlan = undefined;
        }
      }
    }
  }

  /* A card with no words of its own says what it is, as the browser's finish
     did: an empty reply that staged a plan is not an empty reply. */
  if (changed && !out.trim()) {
    say(replyPlan && replyPlan.steps.length ? 'Here is the plan. Approve it on the card and I will make it.' : 'Took that off. The card is empty now.');
  }

  const ok = !error || (!!replyPlan && !!out.trim());

  /* Eumae's log: one row, written before the endpoint sends its last frame
     (a Vercel function is stopped once the response ends). The card's lines
     ride on the last round, so the log shows what the person was asked to
     approve. */
  if (trace) {
    const staged = changed && !!replyPlan && replyPlan.steps.length > 0;
    const last = trace.rounds[trace.rounds.length - 1];
    if (staged && last) last.card = cardLines(replyPlan!).map((l, i) => `${i + 1}. ${l.text}`);
    await writeTurnLog(inp.callerId, trace, { text: out, shown: ok ? null : error, card: staged });
  }

  return {
    ok,
    text: out,
    error: ok ? null : error,
    ...(code ? { code } : {}),
    ...(refillsAt ? { refillsAt } : {}),
    ...(replyPlan ? { plan: replyPlan } : {}),
    steps,
    ...(openItem ? { open: openItem } : {}),
    ...(grounding ? { grounding } : {}),
  };
}

type Part = Record<string, unknown>;
