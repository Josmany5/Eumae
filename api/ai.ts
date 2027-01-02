import type { VercelRequest, VercelResponse } from '@vercel/node';
import { callerToken, verifyCaller } from './_caller.js';
import { readMemories } from './_memory.js';
import { clockOf, readState, stateFromScope, type StateSpec } from './_state.js';

/* The person's own clock from the spec, for turning "tomorrow" into a date on
   their day (the server runs on UTC). Undefined when the spec carries none. */
const personNow = (spec: unknown): Date | undefined =>
  spec && typeof spec === 'object' ? clockOf(spec as StateSpec)?.now : undefined;
import { asksTheClock, composePrompt, toolsFor, type ServerNotes } from './_prompts.js';
import { FREE_ALLOWANCE_USD, monthSpend, nextMonthStart, recordUsage } from './_usage.js';
import { withRequestScope } from './_scope.js';
import { applyCors } from './_cors.js';
import { screenCall } from './_tools/screen.js';
import { RowsTooBigError } from './_tools/rows.js';
import { prepareTurnRows, runToolTurn, searchRequests } from './_tools/turn.js';
import { markBusyChat } from '../src/threads.js';
import { newTrace, shouldLog, writeTurnLog, type TurnTrace } from './_turnlog.js';

/* Google's Chirp 3: HD locales (cloud.google.com/text-to-speech/docs/chirp3-hd,
   read 2026-10-20). The client's list is src/voiceLang.ts. */
const CHIRP_LOCALES = new Set([
  'ar-XA', 'bn-IN', 'bg-BG', 'yue-HK', 'hr-HR', 'cs-CZ', 'da-DK', 'nl-BE', 'nl-NL', 'en-AU', 'en-IN',
  'en-GB', 'en-US', 'et-EE', 'fi-FI', 'fr-CA', 'fr-FR', 'de-DE', 'el-GR', 'gu-IN', 'he-IL', 'hi-IN',
  'hu-HU', 'id-ID', 'it-IT', 'ja-JP', 'kn-IN', 'ko-KR', 'lv-LV', 'lt-LT', 'ml-IN', 'cmn-CN', 'mr-IN',
  'nb-NO', 'pl-PL', 'pt-BR', 'pa-IN', 'ro-RO', 'ru-RU', 'sr-RS', 'sk-SK', 'sl-SI', 'es-ES', 'es-US',
  'sw-KE', 'sv-SE', 'ta-IN', 'te-IN', 'th-TH', 'tr-TR', 'uk-UA', 'ur-IN', 'vi-VN',
]);

/* The two sentences a caller can be told when a provider fails. Neither is the
 * provider's own words: these end up in front of a person, and Google's error
 * body is written for whoever holds the key — it names endpoints and request
 * ids, and it is not ours to republish. The body itself goes to the function
 * log, where it is actually useful. */
const UPSTREAM_ERROR = 'No reply came back. Try again.';
const EMPTY_REPLY = 'The reply came back empty.';
const SPEAK_FAILED = 'Read aloud failed. Try again.';

interface Attachment {
  mimeType: string;
  data: string;
}

function sanitizeAttachments(attachments: unknown): { inlineData: { mimeType: string; data: string } }[] {
  if (!Array.isArray(attachments)) return [];
  const parts: { inlineData: { mimeType: string; data: string } }[] = [];
  let totalBytes = 0;
  const MAX_TOTAL_BYTES = 3 * 1024 * 1024;
  for (const a of attachments as Attachment[]) {
    if (!a || typeof a.mimeType !== 'string' || typeof a.data !== 'string') continue;
    const mimeType = a.mimeType.toLowerCase().trim();
    if (!mimeType.startsWith('image/') && mimeType !== 'application/pdf' && mimeType !== 'text/plain') continue;
    if (!/^[A-Za-z0-9+/=]+$/.test(a.data) || a.data.length < 100) continue;
    if (totalBytes + a.data.length > MAX_TOTAL_BYTES) break;
    totalBytes += a.data.length;
    parts.push({ inlineData: { mimeType, data: a.data } });
  }
  return parts;
}

/* The request meter used to live here: an in-memory count of 120 requests per
   ten minutes per account, per server instance (STANDARD.md 3.2). It is gone
   as of 2026-12-16. What replaces it is the real thing it was standing in for:
   every successful call writes a row to public.ai_usage with what Google
   charged for it (api/_usage.ts, supabase/002_usage.sql), and an account whose
   month has spent the $2 allowance is answered 429 `usage_exhausted` until the
   first of the next month. One count, shared by every instance, because it is
   a sum in the database and not a map in one process.

   verifyCaller lives in api/_caller.ts since the same day — /api/usage needs
   the same door and two copies of "who is this?" is two places to forget the
   no-guests rule in. */

/* The voice `speak` sends to, and the key its price sits under in
   api/_usage.ts. Google bills Chirp 3: HD per character of input text. */
const SPEAK_MODEL = 'chirp3-hd';

/* When the month's allowance comes back, in the three letters a person reads:
   "Jan 1". Always UTC, because that is when the month really turns over here
   (api/_usage.ts monthStart). */
const REFILL_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/* searchRequests (whether Google grounded an answer in a web search) lives in
   api/_tools/turn.ts now with the server loop, which bills each round from it
   too — one copy, imported above. */

/* The three models this server can send to, and the reason for each.
 *
 * `auto` is the entry two things read: a request that names no model at all —
 * which is what Auto sends, since `MODEL_KEYS.Auto` is undefined
 * (src/request.ts) — and a request naming something this table does not have.
 * Both chat branches fall back to `MODEL_IDS.auto`, so this line is the answer
 * to "what answers by default", and the owner set it to `gemini-3.5-flash-lite`
 * (2026-12-24, replacing 2.5 Flash-Lite): what the menu says is what answers.
 * The old setup quietly moved every turn with tools from 2.5 to 3.5 Flash-Lite
 * (2.5 cannot search and call tools in one request), so Auto and Fast were the
 * same model under two labels. The switch is gone and the menu is Auto and Best.
 *
 * One caution belongs beside that choice. Google's deprecation page says the 2.5
 * generation is served only to accounts that used it while it was current — "we
 * are limiting access to the 2.5 models to users who have actively used them in
 * the past" (ai.google.dev/gemini-api/docs/deprecations, read 2026-10-08) — and
 * a project standing up today is exactly the account that never did. That is the
 * note which moved Best off `gemini-2.5-flash` (below). If Auto's first reply
 * fails against the model URL, this is why, and `npm run check:models` with the
 * project's own key says so without sending a message. Fast and Best are both
 * 3.x, so neither depends on that history.
 *
 * `best` was `gemini-2.5-flash`: a model released in June 2025, which Google now
 * serves only to accounts that used the 2.5 generation while it was current,
 * with new projects pointed at 3.5 Flash-Lite or 3.8 Flash. A new deployment is
 * precisely the account that note excludes, so Best would have failed on its
 * first turn, and the label promising the most would have been the one that
 * never answered.
 *
 * `checks/models.mjs` asks Google whether these IDs are still served, so the
 * next retirement is found by running a command rather than by a broken reply.
 */
const MODEL_IDS: Record<string, string> = {
  // 'lite' is what the old "Fast" option sent; it is the same model as Auto now.
  lite: 'gemini-3.5-flash-lite',
  auto: 'gemini-3.5-flash-lite',
  best: 'gemini-3.8-flash',
};


/* The largest request this endpoint will even look at. */
const MAX_BODY_BYTES = 6 * 1024 * 1024;

interface ChatMessage {
  role: string;
  content: string;
}

/* The redirect behind the chip: Google returns redirect URIs, not page URLs.
   Follow them once, server-side, and cache by redirect URI. A chip must open
   the page and show the page's icon — never the redirect host's G, never the
   vertex path. Failures keep the redirect (tapping still lands via Google). */
const redirectCache = new Map<string, string>();

async function resolveSourceUri(uri: string): Promise<string> {
  if (!/^https?:\/\//i.test(uri)) return uri;
  let host = '';
  try {
    host = new URL(uri).hostname.toLowerCase();
  } catch {
    return uri;
  }
  const redirector =
    host.includes('vertexaisearch') ||
    host.includes('google.') ||
    host.includes('googleusercontent');
  if (!redirector) return uri;
  const cached = redirectCache.get(uri);
  if (cached) return cached;
  try {
    const res = await fetch(uri, { method: 'HEAD', redirect: 'follow' });
    const finalUrl = res.url && res.url !== uri ? res.url : uri;
    if (redirectCache.size > 200) redirectCache.clear();
    redirectCache.set(uri, finalUrl);
    return finalUrl;
  } catch {
    return uri;
  }
}

/* The turn's own tool exchange: Eumae's function calls and the app's answers,
   sent back so the model can keep going (read, then plan). Only the four part
   shapes Gemini needs travel, and only in the two roles it accepts; anything
   else is dropped rather than relayed. `thoughtSignature` must ride back on
   the call it came with or newer models refuse the next turn. */
function sanitizeTail(tail: unknown): { role: string; parts: unknown[] }[] {
  if (!Array.isArray(tail)) return [];
  const out: { role: string; parts: unknown[] }[] = [];
  for (const c of tail.slice(0, 24)) {
    if (!c || typeof c !== 'object') continue;
    const role = (c as { role?: unknown }).role === 'model' ? 'model' : 'user';
    const raw = (c as { parts?: unknown }).parts;
    if (!Array.isArray(raw)) continue;
    const parts: unknown[] = [];
    for (const p of raw.slice(0, 64)) {
      if (!p || typeof p !== 'object') continue;
      const o = p as Record<string, unknown>;
      const sig = typeof o.thoughtSignature === 'string' ? { thoughtSignature: o.thoughtSignature } : {};
      if (typeof o.text === 'string') parts.push({ text: o.text, ...sig });
      else if (o.functionCall && typeof (o.functionCall as { name?: unknown }).name === 'string') {
        const fc = o.functionCall as { name: string; args?: unknown };
        parts.push({ functionCall: { name: fc.name, args: fc.args && typeof fc.args === 'object' ? fc.args : {} }, ...sig });
      } else if (o.functionResponse && typeof (o.functionResponse as { name?: unknown }).name === 'string') {
        const fr = o.functionResponse as { name: string; response?: unknown };
        parts.push({ functionResponse: { name: fr.name, response: fr.response && typeof fr.response === 'object' ? fr.response : {} } });
      }
    }
    if (parts.length) out.push({ role, parts });
  }
  return out;
}

function buildContents(message: string, conversationHistory: ChatMessage[] | undefined, attachments: unknown, tail?: unknown) {
  const contents: { role: string; parts: unknown[] }[] = [];
  if (conversationHistory && conversationHistory.length > 0) {
    for (const msg of conversationHistory) {
      contents.push({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: msg.content }],
      });
    }
  }
  contents.push({
    role: 'user',
    parts: [{ text: message }, ...sanitizeAttachments(attachments)],
  });
  contents.push(...sanitizeTail(tail));
  return contents;
}

/* What the server relays of Google's grounding receipt. `searchEntryPoint` is
   pre-rendered HTML for Google's own display ("Vertex AI Search …") — the
   search *method*, not a source — and must never reach the client, where it
   would chip-ify into a fake source. Only chunks (the pages) and the query
   lists travel. */
function cleanGrounding(grounding: unknown): unknown {
  if (!grounding || typeof grounding !== 'object') return grounding;
  const g = grounding as Record<string, unknown>;
  const { searchEntryPoint: _dropped, ...rest } = g;
  return rest;
}

function buildGeminiBody(
  systemPrompt: string,
  message: string,
  conversationHistory: ChatMessage[] | undefined,
  attachments: unknown,
  tools: Record<string, unknown>[] | undefined,
  tail?: unknown,
  useSearch = true
) {
  const combineTools = Array.isArray(tools) && tools.length > 0;
  return {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: buildContents(message, conversationHistory, attachments, tail),
    tools: [
      /* search is left off a turn that asks the time or the date (S7 fix): the
         person's own clock is in the prompt and a page's UTC date is a day
         ahead of their evening. */
      ...(useSearch ? [{ google_search: {} }] : []),
      ...(combineTools ? [{ function_declarations: tools }] : []),
    ],
    ...(combineTools ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
    /* With tools on, the model is choosing which form to fill and how: a cooler
       temperature makes it guess less (task vs event, one object per item). */
    generationConfig: { temperature: combineTools ? 0.3 : 0.7, maxOutputTokens: 16384 },
  };
}

/* The time this function gives itself (S3b). Vercel kills api/ai.ts at 60 s
 * (vercel.json, maxDuration) and a killed function cannot say anything: the
 * stream simply stops, the client reads a dropped connection, and that round's
 * ai_usage row is never written although Google billed it. One deadline now
 * covers the whole request, 50 s from entry — ahead of the ceiling, with room
 * to close a streamed reply the way the app already knows: the sentence
 * (UPSTREAM_ERROR) and {done}, plus the usage row when Google's totals already
 * arrived. The non-stream branch answers 504 with the same sentence.
 * AI_DEADLINE_MS overrides it so checks/server.mjs need not wait 50 s. */
const DEADLINE_MS = 50_000;

function deadlineMs(): number {
  const override = Number(process.env.AI_DEADLINE_MS);
  return Number.isFinite(override) && override > 0 ? override : DEADLINE_MS;
}

/* The system prompt for one turn, with the notes the server writes itself for
 * an Eumae turn (S4, S5): the state of the caller's app and the memories they
 * asked Eumae to remember, both read from their own rows — api/_state.ts and
 * api/_memory.ts — never from the request. The spec is checked first, so a
 * request that is not the app's never reaches the database; a plain chat turn
 * is composed without them. Null is the 400. */
async function promptFor(spec: unknown, token: string, callerId: string): Promise<string | null> {
  if (!composePrompt(spec)) return null;
  const s = spec as { base?: unknown } & StateSpec;
  let notes: ServerNotes | undefined;
  if (s.base === 'eumae') {
    const [state, memory] = await Promise.all([readState(token, callerId, s), readMemories(token, callerId)]);
    notes = { ...(state ? { state } : {}), ...(memory ? { memory } : {}) };
  }
  return composePrompt(spec, notes);
}

/* ── S6: Eumae's tool turn, run here ─────────────────────────────────────── */

/* Said when the account's rows are past the 4 MB a turn may load
 * (api/_tools/rows.ts). Nothing has been read into the model or written. */
const ROWS_TOO_BIG = 'That account has more items than one turn can load right now. Nothing was changed.';

/** The thread this turn is in, when the app named one — checked to be a plain
 *  id and nothing else. Used only to mark the chat busy and to find the plan
 *  card waiting in that thread. */
function threadIdOf(body: Record<string, unknown>): string | undefined {
  const v = body.threadId;
  return typeof v === 'string' && v.trim() && v.length <= 80 && !/[\r\n]/.test(v) ? v.trim() : undefined;
}

/** The plan card the browser has open in that thread, when it named one. */
function planIdOf(body: Record<string, unknown>): string | undefined {
  const v = body.planId;
  return typeof v === 'string' && v.trim() && v.length <= 80 && !/[\r\n]/.test(v) ? v.trim() : undefined;
}

function startSse(res: VercelResponse): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
}

/** The prompt for a tool turn: the caller's rows are loaded into this request's
 *  scope first (rows.ts), so the state block (api/_state.ts) and the tools the
 *  loop runs read the same rows. Null is the 400 a bad spec always was. */
async function toolPrompt(spec: unknown, token: string, callerId: string): Promise<string | null> {
  if (!composePrompt(spec)) return null;
  await prepareTurnRows(token, callerId);
  const s = spec as StateSpec;
  const state = stateFromScope(s);
  const memory = await readMemories(token, callerId);
  return composePrompt(spec, { ...(state ? { state } : {}), ...(memory ? { memory } : {}) });
}

/** The whole streaming answer for a tool turn: the loop streams text through
 *  onText, then the final frames — plan, steps, open, grounding, error, done —
 *  are written here, in the same frame shapes src/chat.ts already reads. */
async function toolStream(opts: {
  res: VercelResponse;
  signal: AbortSignal;
  apiKey: string;
  modelId: string;
  prompt: string;
  tools: Record<string, unknown>[];
  message: string;
  conversationHistory?: ChatMessage[];
  attachments?: unknown;
  token: string;
  callerId: string;
  heard: string;
  now?: Date;
  threadId?: string;
  planId?: string;
  useSearch: boolean;
  trace?: TurnTrace;
}): Promise<void> {
  const { res } = opts;
  let opened = false;
  const write = (frame: unknown) => {
    if (!opened) {
      startSse(res);
      opened = true;
    }
    res.write(`data: ${JSON.stringify(frame)}\n\n`);
  };
  let turn;
  try {
    turn = await runToolTurn({
      apiKey: opts.apiKey,
      modelId: opts.modelId,
      token: opts.token,
      callerId: opts.callerId,
      prompt: opts.prompt,
      tools: opts.tools,
      buildBody: (tail) => buildGeminiBody(opts.prompt, opts.message, opts.conversationHistory, opts.attachments, opts.tools, tail, opts.useSearch),
      upstream: UPSTREAM_ERROR,
      action: 'chatStream',
      heard: opts.heard,
      now: opts.now,
      threadId: opts.threadId,
      planId: opts.planId,
      signal: opts.signal,
      trace: opts.trace,
      onText: (text) => write({ text }),
    });
  } catch (e) {
    if (e instanceof RowsTooBigError && !opened) {
      res.status(413).json({ error: ROWS_TOO_BIG });
      return;
    }
    throw e;
  }
  if (!opened) {
    startSse(res);
    opened = true;
  }
  if (turn.plan) write({ plan: turn.plan });
  if (turn.steps.length) write({ steps: turn.steps });
  if (turn.open) write({ open: turn.open });
  if (turn.grounding) {
    const grounding = cleanGrounding(turn.grounding) as { groundingChunks?: { web?: { uri?: string } }[] } | null;
    try {
      const chunks = grounding?.groundingChunks;
      if (Array.isArray(chunks)) {
        await Promise.all(
          chunks.map(async (chunk) => {
            const uri = chunk?.web?.uri;
            if (typeof uri === 'string' && uri && chunk.web) chunk.web.uri = await resolveSourceUri(uri);
          }),
        );
      }
    } catch {
      /* Resolution failed — relay as-is. */
    }
    write({ grounding });
  }
  if (turn.error) {
    write({
      error: {
        message: turn.error,
        ...(turn.code ? { code: turn.code } : {}),
        ...(turn.refillsAt ? { refillsAt: turn.refillsAt } : {}),
      },
    });
  } else if (!turn.text) {
    write({ error: { message: EMPTY_REPLY } });
  }
  write({ done: true });
  res.end();
}

/* Every request runs in its own storage scope (S3b, api/_scope.ts) and under
 * the one deadline above. `respond` is the endpoint itself, given the signal
 * the deadline aborts. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  return withRequestScope(async () => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), deadlineMs());
    try {
      return await respond(req, res, stop.signal);
    } finally {
      clearTimeout(timer);
    }
  });
}

async function respond(req: VercelRequest, res: VercelResponse, signal: AbortSignal) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  /* A ceiling on the request itself, checked before anything is forwarded: a
     turn carries text and, at most, a few images as base64, and anything far
     past that is not a turn (STANDARD.md 3.7, "No ceiling on message size"). Vercel's own limit is smaller
     still, so this is the belt to that pair of braces. */
  const declared = Number(req.headers['content-length'] ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return res.status(413).json({ error: 'That request is too large.' });
  }

  // The lock: every action requires a signed-in person. Unsigned calls, and
  // anonymous guests left over from the old build, are rejected before the API
  // key is ever touched.
  let callerId: string | null;
  const who: { email?: string } = {};
  try {
    callerId = await verifyCaller(req, who);
  } catch {
    return res.status(500).json({ error: 'Sign-in service is not configured' });
  }
  if (!callerId) {
    return res.status(401).json({ error: 'Sign in required' });
  }
  /* The same token, for the two reads that run as the caller (S4 memories,
     S5 state): callerClient sends it with every query, so row-level security
     is what keeps the answer to their own rows. */
  const token = callerToken(req);
  /* Eumae's log (api/_turnlog.ts): only accounts on LOG_EMAILS — the owner's,
     by default — have their turns written down. */
  const logThis = shouldLog(who.email);
  /* The model as the log names it: the one that answered, and the key asked for. */
  const logModel = (used: string, asked: unknown) => `${used} (${typeof asked === 'string' && asked ? asked : 'auto'})`;

  /* The allowance: $2 of real AI spend a month per signed-in person
     (2026-12-16). Read from the usage table before any provider key is used.
     The read failing is not "no usage" — it is an answer we cannot give
     honestly, so the request stops with 503 rather than run unmetered. */
  let spentUsd: number;
  try {
    spentUsd = await monthSpend(callerId);
  } catch (e) {
    console.error('Usage check failed:', e instanceof Error ? e.message : e);
    return res.status(503).json({ error: 'Usage can’t be checked right now. Try again in a moment.' });
  }
  if (spentUsd >= FREE_ALLOWANCE_USD) {
    const refill = nextMonthStart(new Date());
    return res.status(429).json({
      error: `You’ve used all of this month’s AI usage. It refills ${REFILL_DAY.format(refill)}.`,
      code: 'usage_exhausted',
      refillsAt: refill.toISOString(),
    });
  }

  const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
  const GOOGLE_CLOUD_TTS_KEY = process.env.GOOGLE_CLOUD_TTS_KEY;

  try {
    /* What arrived may not be a body at all — a form post, a bare string, a
       JSON array. Destructuring those used to throw and come back as a 500
       "something went wrong on the server", which blames us for a caller's
       mistake (STANDARD.md 3.7, "A malformed request blames the server"). A body that is not `{ action, data }` is a
       400, said plainly. */
    const raw: unknown = req.body;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return res.status(400).json({ error: 'Unsupported request' });
    }
    const { action, data } = raw as { action?: unknown; data?: unknown };
    if (typeof action !== 'string' || !data || typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ error: 'Unsupported request' });
    }
    const body = data as Record<string, unknown>;

    /* Each action needs its own key. This used to demand the CHAT key before
       looking at the action at all, so read-aloud answered "Gemini API key not
       configured" on a deploy whose speech key was the one missing — pointing
       whoever reads the log at the wrong service (STANDARD.md 3.7). */
    if (action !== 'speak' && !GEMINI_API_KEY) {
      return res.status(500).json({ error: 'Gemini API key not configured' });
    }

    if (action === 'chat') {
      const { conversationHistory, message, attachments } = body as {
        prompt?: unknown;
        conversationHistory?: ChatMessage[];
        message: string;
        attachments?: unknown;
        model?: string;
      };
      /* Eumae's instructions are composed here (api/_prompts.ts) from a spec of
         choices — base, mode, role, language, the person's clock, and the app's
         data for this turn. A request that is not one of those is refused, so
         the endpoint cannot be borrowed with someone's own instructions. */
      const spec = (body as { prompt?: unknown }).prompt;
      /* S6: the tool exchange is the server's own now. A request that carries a
         `tail` (a browser-sent tool result) is refused outright — nothing in it
         reaches the model. */
      if ((body as { tail?: unknown }).tail !== undefined) {
        return res.status(400).json({ error: 'Unsupported request' });
      }
      /* The fallback is the table's own `auto` entry rather than a copy of it: a
         literal here is a second thing to remember to change, and one was
         sitting on this line until checks/models.mjs went looking for it. It is
         also what a request with no model at all gets, which is Auto. */
      const picked = MODEL_IDS[(body as { model?: string }).model || ''] || MODEL_IDS.auto;
      /* The tool list is built here from the spec, not read from the request
         (S3a): a caller's own functionDeclarations is ignored. */
      const tools = toolsFor(spec);
      const modelId = picked;

      /* S6: an Eumae turn with tools runs the round loop right here, on the
         caller's own rows, and answers in one JSON body. */
      if (tools && tools.length) {
        let asked: string | null;
        try {
          asked = await toolPrompt(spec, token, callerId);
        } catch (e) {
          if (e instanceof RowsTooBigError) return res.status(413).json({ error: ROWS_TOO_BIG });
          throw e;
        }
        if (!asked) return res.status(400).json({ error: 'Unsupported request' });
        const prompt = asked;
        const threadId = threadIdOf(body);
        const trace = logThis ? newTrace(message, logModel(modelId, (body as { model?: string }).model), threadId) : undefined;
        const turn = await runToolTurn({
          apiKey: GEMINI_API_KEY ?? '',
          modelId,
          token,
          callerId,
          prompt,
          tools,
          buildBody: (tail) => buildGeminiBody(prompt, message, conversationHistory, attachments, tools, tail, !asksTheClock(message)),
          upstream: UPSTREAM_ERROR,
          action: 'chat',
          heard: [...(conversationHistory ?? []).filter((m) => m.role === 'user').map((m) => m.content), message].join('\n'),
          now: personNow(spec),
          threadId,
          planId: planIdOf(body),
          signal,
          trace,
          onText: () => {},
        });
        if (turn.error) {
          return res.status(turn.code === 'usage_exhausted' ? 429 : 502).json({
            error: turn.error,
            ...(turn.code ? { code: turn.code } : {}),
            ...(turn.refillsAt ? { refillsAt: turn.refillsAt } : {}),
          });
        }
        return res.status(200).json({
          response: turn.text,
          plan: turn.plan ?? null,
          steps: turn.steps,
          open: turn.open ?? null,
          grounding: cleanGrounding(turn.grounding ?? null),
        });
      }

      const prompt = await promptFor(spec, token, callerId);
      if (!prompt) {
        return res.status(400).json({ error: 'Unsupported request' });
      }
      /* A plain turn (no tools — a page, a base chat) is one round in
         the log. */
      const trace = logThis ? newTrace(message, logModel(modelId, (body as { model?: string }).model), threadIdOf(body)) : undefined;
      const plainLog = async (text: string, shown: string | null, finish = '', detail?: string) => {
        if (!trace) return;
        trace.rounds.push({ text, finish, ms: Date.now() - trace.started, calls: [] });
        if (detail) trace.error = detail;
        await writeTurnLog(callerId as string, trace, { text, shown, card: false });
      };

      let result: {
        candidates?: { content?: { parts?: { text?: string; functionCall?: { name: string; args: unknown } }[] }; groundingMetadata?: unknown; finishReason?: string }[];
        usageMetadata?: { cachedContentTokenCount?: number; promptTokenCount?: number; candidatesTokenCount?: number };
      };
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${GEMINI_API_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              buildGeminiBody(prompt, message, conversationHistory, attachments, tools, undefined, !asksTheClock(message))
            ),
            signal,
          }
        );

        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          console.error('Gemini chat failed:', response.status, detail.slice(0, 500));
          await plainLog('', UPSTREAM_ERROR, '', `HTTP ${response.status}: ${detail}`);
          return res.status(502).json({ error: UPSTREAM_ERROR });
        }

        result = (await response.json()) as typeof result;
      } catch (e) {
        /* The deadline stopped it before Google answered (S3b): a plain 504
           with the sentence every provider failure uses. */
        if (signal.aborted) {
          await plainLog('', UPSTREAM_ERROR, '', 'Stopped at the endpoint deadline before Google answered.');
          return res.status(504).json({ error: UPSTREAM_ERROR });
        }
        throw e;
      }
      const parts = (result.candidates?.[0]?.content?.parts) || [];
      const aiResponse = parts.map((p) => p?.text || '').join('');
      const functionCalls = parts
        .filter((p) => p?.functionCall)
        .map((p) => {
          const name = p.functionCall!.name;
          const args = p.functionCall!.args || {};
          const screened = screenCall(name, args as Record<string, unknown>, personNow(spec));
          return { name, args, ...(screened.ok ? {} : { refused: screened.error }) };
        });

      const usage = result.usageMetadata || {};
      const grounding = result.candidates?.[0]?.groundingMetadata || null;
      /* The bill, one row: Google's own token counts and whether it searched. */
      await recordUsage(callerId, {
        action: 'chat',
        model: modelId,
        inputTokens: usage.promptTokenCount || 0,
        outputTokens: usage.candidatesTokenCount || 0,
        cachedTokens: usage.cachedContentTokenCount || 0,
        searches: searchRequests(grounding),
      });
      if (trace) trace.searched = searchRequests(grounding) > 0;
      await plainLog(aiResponse, null, result.candidates?.[0]?.finishReason ?? '');
      return res.status(200).json({
        response: aiResponse,
        functionCalls,
        usage: {
          cachedTokens: usage.cachedContentTokenCount || 0,
          inputTokens: usage.promptTokenCount || 0,
          outputTokens: usage.candidatesTokenCount || 0,
        },
        grounding: cleanGrounding(grounding),
      });
    }

    if (action === 'chatStream') {
      const { conversationHistory, message, attachments } = body as {
        prompt?: unknown;
        conversationHistory?: ChatMessage[];
        message: string;
        attachments?: unknown;
        model?: string;
      };
      /* Eumae's instructions are composed here (api/_prompts.ts) from a spec of
         choices — base, mode, role, language, the person's clock, and the app's
         data for this turn. A request that is not one of those is refused, so
         the endpoint cannot be borrowed with someone's own instructions. */
      const spec = (body as { prompt?: unknown }).prompt;
      /* S6: the tool exchange is the server's own now. A request that carries a
         `tail` (a browser-sent tool result) is refused outright — nothing in it
         reaches the model. */
      if ((body as { tail?: unknown }).tail !== undefined) {
        return res.status(400).json({ error: 'Unsupported request' });
      }
      /* The fallback is the table's own `auto` entry rather than a copy of it: a
         literal here is a second thing to remember to change, and one was
         sitting on this line until checks/models.mjs went looking for it. It is
         also what a request with no model at all gets, which is Auto. */
      const picked = MODEL_IDS[(body as { model?: string }).model || ''] || MODEL_IDS.auto;
      /* The tool list is built here from the spec, not read from the request
         (S3a): a caller's own functionDeclarations is ignored. */
      const tools = toolsFor(spec);
      const modelId = picked;

      /* S6: an Eumae turn with tools runs its rounds here — the caller's rows
         in this request's scope, every call screened and run by the dispatcher,
         writes staged in `plans` — and streams text, then steps, the plan and
         anything to open. The browser sends no tool results and gets no calls
         to run. */
      if (tools && tools.length) {
        let asked: string | null;
        try {
          asked = await toolPrompt(spec, token, callerId);
        } catch (e) {
          if (e instanceof RowsTooBigError) return res.status(413).json({ error: ROWS_TOO_BIG });
          throw e;
        }
        if (!asked) return res.status(400).json({ error: 'Unsupported request' });
        const prompt = asked;
        const threadId = threadIdOf(body);
        if (threadId) markBusyChat(threadId);
        const trace = logThis ? newTrace(message, logModel(modelId, (body as { model?: string }).model), threadId) : undefined;
        return toolStream({
          res,
          signal,
          apiKey: GEMINI_API_KEY ?? '',
          modelId,
          prompt,
          tools,
          message,
          conversationHistory,
          attachments,
          token,
          callerId,
          heard: [...(conversationHistory ?? []).filter((m) => m.role === 'user').map((m) => m.content), message].join('\n'),
          now: personNow(spec),
          threadId,
          planId: planIdOf(body),
          useSearch: !asksTheClock(message),
          trace,
        });
      }

      const prompt = await promptFor(spec, token, callerId);
      if (!prompt) {
        return res.status(400).json({ error: 'Unsupported request' });
      }
      /* A plain turn is one round in the log (see the chat branch). */
      const trace = logThis ? newTrace(message, logModel(modelId, (body as { model?: string }).model), threadIdOf(body)) : undefined;
      let streamFinish = '';
      let streamDetail: string | undefined;
      let streamText = '';
      const plainLog = async (shown: string | null) => {
        if (!trace) return;
        trace.rounds.push({ text: streamText, finish: streamFinish, ms: Date.now() - trace.started, calls: [] });
        if (streamDetail) trace.error = streamDetail;
        await writeTurnLog(callerId as string, trace, { text: streamText, shown, card: false });
      };

      let geminiRes: Response;
      try {
        geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:streamGenerateContent?alt=sse&key=${GEMINI_API_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              buildGeminiBody(prompt, message, conversationHistory, attachments, tools, undefined, !asksTheClock(message))
            ),
            signal,
          }
        );
      } catch (e) {
        /* The deadline stopped it before the stream opened (S3b): not one byte
           has been written, so this is still an ordinary answer. */
        if (signal.aborted) {
          streamDetail = 'Stopped at the endpoint deadline before Google answered.';
          await plainLog(UPSTREAM_ERROR);
          return res.status(504).json({ error: UPSTREAM_ERROR });
        }
        throw e;
      }

      if (!geminiRes.ok || !geminiRes.body) {
        const detail = await geminiRes.text().catch(() => '');
        console.error('Gemini stream refused:', geminiRes.status, detail.slice(0, 500));
        streamDetail = `HTTP ${geminiRes.status}: ${detail}`;
        await plainLog(UPSTREAM_ERROR);
        /* Not one byte has been sent yet, so this is still an ordinary failed
           request: the caller reads it off `res.ok` and never has to hunt for
           an error inside a stream that never opened. */
        return res.status(502).json({ error: UPSTREAM_ERROR });
      }

      startSse(res);

      const reader = geminiRes.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let sawDataEvents = false;
      /* What the relay managed to say, and what went wrong if it did. Both
         exist for one reason: a stream that dies halfway must not look like a
         reply that finished. The client is told, inside the stream, that the
         rest is missing. */
      let emittedAnything = false;
      let streamError: string | null = null;
      const extractText = (chunk: { candidates?: { content?: { parts?: { text?: string }[] } }[] }) => {
        const parts = chunk?.candidates?.[0]?.content?.parts || [];
        return parts.map((p) => p?.text || '').join('');
      };
      const emitText = (text: string) => {
        if (!text) return;
        emittedAnything = true;
        streamText += text;
        res.write(`data: ${JSON.stringify({ text })}\n\n`);
      };
      let streamGrounding: unknown = null;
      /* The last chunk Gemini sends carries the whole stream's token totals.
         This used to be ignored entirely, which is why a streamed reply had no
         receipt at all (2026-12-16): the bill is written from these numbers. */
      let streamUsage: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number } | null = null;
      /* Each functionCall part Gemini streams is one whole call. They used to be
         merged when two in a row shared a name — which turned "create_tasks" twice
         into one call with the second list written over the first. Now every
         part is its own call, relayed with its thought signature. */
      /* Every call is screened before it is relayed (S3a, src/eumae/screen.ts):
         a refusal still rides with the call, as `refused`, so the app can answer
         the model without dispatching it and an old tab that ignores the key
         still lets the dispatcher refuse it in the same words. */
      const emitFunctionCall = (call: { name: string; args: Record<string, unknown>; sig?: string }) => {
        emittedAnything = true;
        const screened = screenCall(call.name, call.args, personNow(spec));
        res.write(`data: ${JSON.stringify({ functionCall: { name: call.name, args: call.args }, ...(screened.ok ? {} : { refused: screened.error }), ...(call.sig ? { sig: call.sig } : {}) })}\n\n`);
      };
      const handleFunctionCallParts = (parts: { text?: string; thoughtSignature?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }[]) => {
        for (const p of parts) {
          const fc = p?.functionCall;
          if (!fc || !fc.name) continue;
          emitFunctionCall({ name: fc.name, args: fc.args || {}, sig: typeof p.thoughtSignature === 'string' ? p.thoughtSignature : undefined });
        }
      };
      const handlePayload = (payload: string) => {
        if (!payload || payload === '[DONE]') return;
        let chunk: {
          error?: { message?: string; status?: string };
          candidates?: { content?: { parts?: { text?: string; thoughtSignature?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }[] }; groundingMetadata?: unknown; finishReason?: string }[];
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
        };
        try {
          chunk = JSON.parse(payload);
        } catch {
          return;
        }
        /* A stream can fail in the middle, and Gemini reports that the same way
           it reports everything else: as one more event. It used to be parsed
           straight past — an error payload has no `candidates`, so it read as an
           empty chunk, and the reply simply stopped mid-sentence with nothing
           said about it. */
        if (chunk.error) {
          console.error('Gemini stream error event:', JSON.stringify(chunk.error).slice(0, 500));
          streamError = UPSTREAM_ERROR;
          streamDetail = `Stream error event: ${JSON.stringify(chunk.error)}`;
          return;
        }
        if (chunk.usageMetadata) streamUsage = chunk.usageMetadata;
        const c = chunk?.candidates?.[0];
        const parts = c?.content?.parts || [];
        if (c?.groundingMetadata) streamGrounding = c.groundingMetadata;
        if (typeof c?.finishReason === 'string') streamFinish = c.finishReason;
        handleFunctionCallParts(parts);
        emitText(extractText(chunk));
      };
      const drainEvents = () => {
        let idx: number;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const rawEvent = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const dataLines: string[] = [];
          for (const line of rawEvent.split('\n')) {
            if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length) {
            sawDataEvents = true;
            handlePayload(dataLines.join('\n'));
          }
        }
      };
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
          drainEvents();
        }
        buf += decoder.decode().replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        drainEvents();
        if (!sawDataEvents && buf.trim()) {
          const text = buf.trim();
          let depth = 0, inStr = false, esc = false, start = -1;
          for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (inStr) {
              if (esc) esc = false;
              else if (ch === '\\') esc = true;
              else if (ch === '"') inStr = false;
            } else if (ch === '"') {
              inStr = true;
            } else if (ch === '{') {
              if (depth === 0) start = i;
              depth++;
            } else if (ch === '}') {
              depth--;
              if (depth === 0 && start !== -1) {
                try {
                  emitText(extractText(JSON.parse(text.slice(start, i + 1))));
                } catch { /* skip malformed piece */ }
                start = -1;
              }
            }
          }
        }
      } catch (e) {
        /* A read that fails after the deadline aborted the upstream fetch is
           the timeout (S3b), not a broken relay: same sentence, said as the
           deadline, and the stream still closes with {error} then {done}. */
        if (signal.aborted) console.error('chatStream stopped at the deadline');
        else console.error('chatStream relay error:', e);
        streamError = UPSTREAM_ERROR;
        streamDetail = signal.aborted
          ? 'Stopped at the endpoint deadline while Google was still answering.'
          : `Relay error: ${e instanceof Error ? e.message : String(e)}`;
      }
      /* Nothing came back at all and nothing said why. An empty reply is not a
         silent success either. */
      if (!emittedAnything && !streamError) streamError = EMPTY_REPLY;
      if (streamError) res.write(`data: ${JSON.stringify({ error: { message: streamError } })}\n\n`);
      /* The bill, one row: Google's own totals from the last chunk, and whether
         it grounded the answer. Written for a stream that finished, and also for
         one that broke *after* Google sent totals — that answer was produced and
         billed, whatever the relay managed to pass on. A stream that broke with
         no totals at all (refused, or cut off early) writes nothing, and a
         finished stream with no totals is recorded as zero tokens and said out
         loud in the log, so the gap is findable. */
      if (!streamError || streamUsage) {
        if (!streamUsage) console.error('chatStream: Google sent no usage totals; recorded as zero tokens');
        const totals: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number } =
          streamUsage || {};
        await recordUsage(callerId, {
          action: 'chatStream',
          model: modelId,
          inputTokens: totals.promptTokenCount || 0,
          outputTokens: totals.candidatesTokenCount || 0,
          cachedTokens: totals.cachedContentTokenCount || 0,
          searches: searchRequests(streamGrounding),
        });
      }
      if (streamGrounding) {
        /* Resolve redirect URIs to real page URLs before relaying, so chips
           open and show the page — never the redirect host. One HEAD per
           redirect URI, cached; failures keep the redirect. */
        try {
          const gchunks = (streamGrounding as { groundingChunks?: { web?: { uri?: string } }[] })
            ?.groundingChunks;
          if (Array.isArray(gchunks)) {
            await Promise.all(
              gchunks.map(async (gchunk) => {
                const guri = gchunk?.web?.uri;
                if (typeof guri === 'string' && guri && gchunk.web) {
                  gchunk.web.uri = await resolveSourceUri(guri);
                }
              }),
            );
          }
        } catch {
          /* Resolution failed — relay as-is, client filters. */
        }
        res.write(`data: ${JSON.stringify({ grounding: cleanGrounding(streamGrounding) })}\n\n`);
      }
      if (trace) trace.searched = searchRequests(streamGrounding) > 0;
      await plainLog(streamError);
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
      return;
    }

    /* Transcribe (Jan 1, his yes): the mic on Auto. The phone's own listener
       has to be told one language up front, so on Auto the app records a
       stretch of speech and sends it here, and Gemini writes down what was
       said in whatever languages were spoken, mixing included. The audio is
       used for this one call and never stored. Priced like any other call on
       the model (gemini-3.5-flash-lite bills audio at its text rate). */
    if (action === 'transcribe') {
      const { audio, mimeType } = body as { audio?: unknown; mimeType?: unknown };
      if (typeof audio !== 'string' || !audio || audio.length > 6_000_000 || !/^[A-Za-z0-9+/=]+$/.test(audio)) {
        return res.status(400).json({ error: 'Unsupported request' });
      }
      const mime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';
      if (!/^audio\/[a-z0-9.+-]{1,40}$/.test(mime)) {
        return res.status(400).json({ error: 'Unsupported request' });
      }
      const modelId = MODEL_IDS.auto;
      const instruction =
        'Write down exactly what is said in this recording, word for word, in the language or languages actually spoken. ' +
        'Keep every word in its own language and its own script; if the speaker switches languages, switch with them. ' +
        'Do not translate, answer, summarize, explain or add anything. ' +
        'If nothing is said, or it is only noise, reply with nothing at all. Output only the words.';
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${GEMINI_API_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data: audio } }, { text: instruction }] }],
              generationConfig: { temperature: 0 },
            }),
          },
        );
        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          console.error('Transcribe failed:', response.status, detail.slice(0, 500));
          return res.status(502).json({ error: 'Could not hear that. Try again.' });
        }
        const result = (await response.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        };
        const text = (result.candidates?.[0]?.content?.parts ?? [])
          .map((p) => p?.text || '')
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        await recordUsage(callerId as string, {
          action: 'transcribe',
          model: modelId,
          inputTokens: result.usageMetadata?.promptTokenCount,
          outputTokens: result.usageMetadata?.candidatesTokenCount,
        });
        return res.status(200).json({ text });
      } catch (e) {
        console.error('Transcribe error:', e instanceof Error ? e.message : e);
        return res.status(502).json({ error: 'Could not hear that. Try again.' });
      }
    }

    if (action === 'speak') {
      const { text, voice = 'female', voiceGender, rate, lang } = body as {
        text: string;
        voice?: string;
        voiceGender?: string;
        rate?: string;
        lang?: string;
      };
      /* The voice language (src/voiceLang.ts): one of Google's Chirp 3: HD
         locales, or US English. Anything else is US English. */
      const locale = typeof lang === 'string' && CHIRP_LOCALES.has(lang) ? lang : 'en-US';
      let speakingRate = parseFloat(rate || '');
      if (!isFinite(speakingRate)) speakingRate = 1.0;
      speakingRate = Math.min(4.0, Math.max(0.25, speakingRate));
      const serverStart = Date.now();

      if (!GOOGLE_CLOUD_TTS_KEY) {
        /* 200 with no audio is indistinguishable from a working voice that
           chose to say nothing, so nobody can tell whether to fix the deploy or
           to try again. 501 says the server was never given this ability,
           which is exactly what is true. */
        return res.status(501).json({ error: 'Read aloud is not set up on this server.' });
      }

      try {
        const cleanedText = text
          .replace(/\*\*/g, '')
          .replace(/\*/g, '')
          .replace(/_/g, '')
          .replace(/`/g, '')
          .replace(/#{1,6}\s/g, '')
          .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
          .trim();

        let voiceName = voice;
        let ssmlGender = voiceGender;
        if (voice === 'male') {
          voiceName = 'en-US-Chirp3-HD-Achird';
          ssmlGender = 'MALE';
        } else if (!voice || voice === 'female' || (typeof voice === 'string' && !/^[a-z]{2,3}-[A-Z]{2}-Chirp3-HD-[A-Za-z]+$/.test(voice))) {
          voiceName = 'en-US-Chirp3-HD-Achernar';
          ssmlGender = 'FEMALE';
        }
        if (ssmlGender !== 'MALE' && ssmlGender !== 'FEMALE') {
          /* A name handed over without a gender — the client sends the name alone
             (src/voices.ts) — gets Google's own for that name, taken from the
             voice list on cloud.google.com/text-to-speech/docs/chirp3-hd (read
             2026-10-08): those sixteen are the male voices of the Chirp 3: HD set
             for en-US, and every other name in it is female. The two branches
             above are for *labels* — `male`, `female`, anything that is not a
             Chirp 3: HD name — and a real name is not one of them, so defaulting
             it to female would make Puck and Fenrir sound like Achernar. */
          ssmlGender = /-(Achird|Algenib|Algieba|Alnilam|Charon|Enceladus|Fenrir|Iapetus|Orus|Puck|Rasalgethi|Sadachbia|Sadaltager|Schedar|Umbriel|Zubenelgenubi)$/.test(
            voiceName || '',
          )
            ? 'MALE'
            : 'FEMALE';
        }

        /* Same voice, the chosen language: Google names every Chirp 3: HD voice
           <locale>-Chirp3-HD-<name>, and the thirty names exist in each locale. */
        voiceName = `${locale}-Chirp3-HD-${(voiceName || '').replace(/^.*-Chirp3-HD-/, '')}`;

        const googleStart = Date.now();
        const ttsResponse = await fetch(
          `https://texttospeech.googleapis.com/v1/text:synthesize?key=${GOOGLE_CLOUD_TTS_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              input: { text: cleanedText },
              voice: { languageCode: locale, name: voiceName, ssmlGender },
              audioConfig: { audioEncoding: 'MP3', speakingRate, pitch: 0.0 },
            }),
          }
        );
        const googleMs = Date.now() - googleStart;

        if (ttsResponse.ok) {
          const result = (await ttsResponse.json()) as { audioContent?: string };
          if (result.audioContent) {
            /* The bill: Chirp 3: HD prices the text sent, character for
               character — the cleaned text is exactly what went to Google. */
            await recordUsage(callerId, {
              action: 'speak',
              model: SPEAK_MODEL,
              audioChars: cleanedText.length,
            });
            return res.status(200).json({
              audio: result.audioContent,
              mimeType: 'audio/mpeg',
              timing: { serverMs: Date.now() - serverStart, googleMs },
            });
          }
          console.error('TTS: Google returned 200 but no audioContent');
          return res.status(502).json({ error: SPEAK_FAILED });
        }
        let errBody = '';
        try { errBody = await ttsResponse.text(); } catch { errBody = '(unreadable)'; }
        console.error('TTS: Google rejected the request, status', ttsResponse.status, 'body:', errBody.substring(0, 500));
      } catch (err) {
        console.error('TTS error:', err);
      }

      return res.status(502).json({ error: SPEAK_FAILED });
    }

    /* A live-voice action (`mintLiveToken`, a Gemini Live session token) used to
       sit here. It is gone because nothing anywhere asked for it: the mockup
       — the design source for this app's voice — has no live session in it at
       all. Its voice is voice *typing* in (1786) and cloud TTS out (1677), and
       this server's `speak` is that TTS. Keeping an endpoint no screen can
       reach is how a deployment grows an attack surface nobody is watching, and
       this one's failure was also the only branch that could not be made honest
       on its own terms — it threw the provider's own text at a 500. */

    if (action === 'generateImage') {
      const { prompt, aspectRatio, images } = body as {
        prompt?: string;
        aspectRatio?: string;
        images?: { mimeType?: string; data?: string }[];
      };
      const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 2000) : '';
      if (!cleanPrompt) {
        return res.status(400).json({ error: 'Missing image prompt' });
      }
      const inputImages = Array.isArray(images)
        ? images.filter((i) => i && typeof i.data === 'string' && (i.data as string).length > 0).slice(0, 4)
        : [];
      const inputBytes = inputImages.reduce((n, i) => n + Math.ceil(((i.data as string) || '').length * 3 / 4), 0);
      if (inputBytes > 15 * 1024 * 1024) {
        return res.status(400).json({ error: 'Those images are too large (over ~15MB). Try a smaller image.' });
      }
      const validRatios = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
      const ratio = validRatios.includes(aspectRatio || '') ? aspectRatio : undefined;

      /* `gemini-2.5-flash-image` carries a shutdown date of March 15, 2027, and
         the same page names this model as its replacement (read 2026-10-08), so
         the countdown is removed now instead of waited out later. */
      const imgRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-image:generateContent?key=${GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                ...inputImages.map((i) => ({ inlineData: { mimeType: i.mimeType || 'image/png', data: i.data } })),
                { text: cleanPrompt },
              ],
            }],
            generationConfig: {
              responseModalities: ['TEXT', 'IMAGE'],
              ...(ratio ? { imageConfig: { aspectRatio: ratio } } : {}),
            },
          }),
        }
      );
      if (!imgRes.ok) {
        const errorText = await imgRes.text();
        throw new Error(`Image model error: ${imgRes.statusText} - ${errorText}`);
      }
      const imgResult = (await imgRes.json()) as {
        candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] } }[];
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          candidatesTokensDetails?: { modality?: string; tokenCount?: number }[];
        };
      };
      const imgParts = imgResult.candidates?.[0]?.content?.parts || [];
      const imgPart = imgParts.find(
        (p) => p?.inlineData?.data && /^image\//.test(p.inlineData.mimeType || '')
      );
      if (!imgPart?.inlineData) {
        const said = imgParts.map((p) => p?.text || '').join('').trim();
        return res.status(502).json({
          error: said
            ? `The image model declined: ${said.slice(0, 300)}`
            : 'The image model returned no image.',
        });
      }
      /* The bill: the image model prices image output tokens apart from text
         ones ($30 vs $1.50 per 1M, api/_usage.ts), and Google says which is
         which in candidatesTokensDetails. Without that breakdown every output
         token is priced at the image rate — the careful side of an unknown. */
      const imgUsage = imgResult.usageMetadata || {};
      const outputTokens = imgUsage.candidatesTokenCount || 0;
      const details = Array.isArray(imgUsage.candidatesTokensDetails) ? imgUsage.candidatesTokensDetails : [];
      let imageTokens = 0;
      if (details.length) {
        for (const d of details) {
          if (d && typeof d.modality === 'string' && d.modality.toUpperCase() === 'IMAGE') {
            imageTokens += typeof d.tokenCount === 'number' && d.tokenCount > 0 ? d.tokenCount : 0;
          }
        }
      } else {
        imageTokens = outputTokens;
      }
      await recordUsage(callerId, {
        action: 'generateImage',
        model: 'gemini-3.1-flash-lite-image',
        inputTokens: imgUsage.promptTokenCount || 0,
        outputTokens,
        imageTokens,
        images: 1,
      });
      return res.status(200).json({
        image: {
          mimeType: imgPart.inlineData.mimeType || 'image/png',
          data: imgPart.inlineData.data,
        },
      });
    }

    return res.status(400).json({ error: 'Unknown action' });
  } catch (error) {
    /* Whatever it was, it is ours to read and not the caller's — the messages
       thrown above carry provider status text and provider bodies. */
    console.error('AI API Error:', error);
    return res.status(500).json({ error: 'Something went wrong on the server.' });
  }
}
