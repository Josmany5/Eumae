import type { ApiChatBody } from './request';
import { accessToken } from './auth';
import type { EumaeStep, Opened, Plan } from './eumae/plan';

/* The sender — what posts a turn to /api/ai and reads the reply back.
 *
 *  The server has spoken this protocol since it was written; nothing ever read
 *  it. `chatStream` (api/ai.ts:290) relays Gemini as Server-Sent Events, one
 *  `data: {...}` frame per piece, and the shape of those frames is its own:
 *
 *    { text }                  a piece of the reply — appended to the whole
 *    { functionCall }          the model asked for a tool (before S6; the
 *                              server runs tools itself now and the reader is
 *                              kept for a tab that still talks to an old server)
 *    { functionCall, refused } the same, refused by the server's screen (S3a)
 *    { grounding }             a search happened behind this answer
 *    { plan }                  S6: the plan card this turn staged or changed
 *    { steps }                 S6: the rows under the reply ("Read the overview")
 *    { open }                  S6: an item the model asked to open
 *    { error: { message } }    the relay could not finish, and the sentence is
 *                              already written for a person to read; the
 *                              server's `code` and `refillsAt` ride inside it
 *    { done: true }            the last frame, always
 *
 *  The mockup reads the same stream (1880) and its reader is the reason this file
 *  is split the way it is: `takeEvents` and `parseEvent` are pure, so the part
 *  that can fail silently — a frame split across two network chunks, a blank
 *  keep-alive line, a piece arriving after `done` — is the part that can be
 *  tested without a browser and without a network.
 *
 *  Three of its behaviours are deliberate, and each is a bug avoided:
 *
 *  - A frame only counts when the blank line after it arrives. The server ends
 *    every frame with `\n\n`, and a chunk boundary can land between the JSON and
 *    that blank line; parsing what has arrived so far would mean parsing half a
 *    JSON object and losing a piece of the answer.
 *  - `error` is not fatal. It arrives *before* `grounding` and `done`, and can
 *    follow real text — a relay that died mid-answer — so the text already
 *    received is kept, and the sentence is kept beside it.
 *  - The reply is only `ok` when no error arrived and something did. An answer of
 *    no words at all is not a success that happened to be short: the server
 *    normally says so itself (`EMPTY_REPLY`) and this is the backstop.
 */

/** One frame, as much as the app needs of it. `call` is carried rather than
 *  dropped: a tool request means the answer is not finished, and there is no
 *  harness to run one yet — whoever builds it needs to see these arrive. */
export type StreamEvent =
  | { kind: 'text'; text: string }
  | { kind: 'call'; name: string; args: Record<string, unknown>; sig?: string }
  | { kind: 'refused'; name: string; args: Record<string, unknown>; error: string; sig?: string }
  | { kind: 'grounding'; grounding: unknown }
  | { kind: 'plan'; plan: Plan }
  | { kind: 'steps'; steps: EumaeStep[] }
  | { kind: 'open'; open: Opened }
  | { kind: 'error'; message: string; code?: string; refillsAt?: string }
  | { kind: 'done' };

/** Whole frames out of what has arrived, and what is left over.
 *
 *  Returns the leftovers rather than keeping them, so the caller's buffer is a
 *  plain string and this stays a function: `rest` is what the next chunk has to
 *  be appended to. CRLF is normalised because SSE allows both line endings and a
 *  proxy is entitled to rewrite them. */
export function takeEvents(buffer: string): { frames: string[]; rest: string } {
  let rest = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const frames: string[] = [];
  for (;;) {
    const end = rest.indexOf('\n\n');
    if (end === -1) return { frames, rest };
    frames.push(rest.slice(0, end));
    rest = rest.slice(end + 2);
  }
}

/* The sentences this side owns. Every one of them is said to a person whose reply
   did not arrive, so each is a full sentence about what to do next — and the
   server's own failure sentences are passed through untranslated rather than
   rewritten, because it is the end that knows what went wrong. */
const UNKNOWN_FAILURE = 'No reply came back. Try again.';
const UNREACHABLE = 'Could not reach Eumae. Check the connection and try again.';
const CUT_SHORT = 'The connection dropped before the reply finished.';
const EMPTY = 'The reply came back empty.';
const NO_SERVER = 'This build has no server behind it — /api/ai is not answering.';
const SIGNED_OUT = 'Sign in to get a reply.';

/** One frame's meaning, or null if it says nothing this version knows.
 *
 *  Null rather than a throw for three real cases: a `:`-comment keep-alive (the
 *  server sends none, a proxy may), a frame with no `data:` line at all, and JSON
 *  that is not one of the frames above. An unrecognised frame is a newer server
 *  talking, which is not a reason to fail a reply that is arriving fine.
 *
 *  There is no `[DONE]` case: that sentinel is Gemini's, consumed on the server
 *  (api/ai.ts:365), and the end of *this* stream is the `done` frame. */
export function parseEvent(frame: string): StreamEvent | null {
  const lines = frame.split('\n').filter((line) => line.startsWith('data:'));
  if (!lines.length) return null;
  const payload = lines.map((line) => line.slice(5).trim()).join('\n');

  let body: {
    text?: unknown;
    functionCall?: { name?: unknown; args?: unknown };
    refused?: unknown;
    sig?: unknown;
    grounding?: unknown;
    error?: unknown;
    done?: unknown;
    plan?: unknown;
    steps?: unknown;
    open?: unknown;
  };
  try {
    body = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;

  if (typeof body.text === 'string') return { kind: 'text', text: body.text };
  if (body.functionCall && typeof body.functionCall.name === 'string') {
    const args = body.functionCall.args;
    const asked = {
      name: body.functionCall.name,
      args: args && typeof args === 'object' ? (args as Record<string, unknown>) : {},
      ...(typeof body.sig === 'string' ? { sig: body.sig } : {}),
    };
    if (typeof body.refused === 'string' && body.refused) {
      /* The server screened this call out (S3a): it is still carried, with the
         sentence it was refused with, so the loop can answer the model without
         dispatching it. An older reader that knows no `refused` key reads it as
         an ordinary call and lets the dispatcher refuse it with the same words. */
      return { kind: 'refused', ...asked, error: body.refused };
    }
    return { kind: 'call', ...asked };
  }
  if (body.error) {
    /* `{ error: { message } }` is the stream's own spelling (api/ai.ts:409); a
       bare `{ error: "..." }` is accepted too, because that is what the server's
       non-streaming answers look like and the reader should not care which end
       of the same server it is reading. A turn that ran out of usage mid-way
       carries the same `code` and `refillsAt` a 429 does. */
    const said =
      typeof body.error === 'string' ? body.error : (body.error as { message?: unknown }).message;
    const o = typeof body.error === 'object' && body.error ? (body.error as { code?: unknown; refillsAt?: unknown }) : null;
    return {
      kind: 'error',
      message: typeof said === 'string' && said ? said : UNKNOWN_FAILURE,
      ...(typeof o?.code === 'string' ? { code: o.code } : {}),
      ...(typeof o?.refillsAt === 'string' ? { refillsAt: o.refillsAt } : {}),
    };
  }
  if (body.grounding) return { kind: 'grounding', grounding: body.grounding };
  if (body.plan && typeof body.plan === 'object') {
    const p = body.plan as Partial<Plan>;
    if (typeof p.id === 'string' && Array.isArray(p.steps) && typeof p.status === 'string') return { kind: 'plan', plan: p as Plan };
  }
  if (Array.isArray(body.steps)) {
    const steps = body.steps.filter((s): s is EumaeStep => !!s && typeof s === 'object' && typeof (s as EumaeStep).label === 'string' && typeof (s as EumaeStep).ok === 'boolean');
    if (steps.length) return { kind: 'steps', steps };
  }
  if (body.open && typeof body.open === 'object') {
    const o = body.open as Partial<Opened>;
    if ((o.k === 'task' || o.k === 'event' || o.k === 'goal') && typeof o.id === 'string') return { kind: 'open', open: { k: o.k, id: o.id } };
  }
  if (body.done) return { kind: 'done' };
  return null;
}

/** What came back, and whether it came back whole. */
export interface Reply {
  /** True only when the reply arrived whole: no error, and something in it. */
  ok: boolean;
  /** The reply as far as it arrived. Kept even when `ok` is false — half an
   *  answer is still what the model said — and this is what Read aloud reads. */
  text: string;
  /** One sentence for the person when `ok` is false, else null. */
  error: string | null;
  /** Machine-readable reason, when the server sent one. Today the only code is
   *  `'usage_exhausted'`: the month's AI allowance is used up, and the screen
   *  draws a friendly card (with the add-usage / upgrade doors) instead of a
   *  red note. It is carried by the streaming path too, straight from the
   *  server's 429 (api/ai.ts). */
  code?: string;
  /** When the usage refills, ISO — sent beside `usage_exhausted`. */
  refillsAt?: string;
  /** A tool the model asked for before finishing, if it asked for one. */
  call: { name: string; args: Record<string, unknown> } | null;
  /** Every tool call in the reply, in order, each with its thought signature.
   *  `refused` is the server's sentence when its screen turned the call down.
   *  Empty for an Eumae turn since S6: the server runs the tools itself. */
  calls?: { name: string; args: Record<string, unknown>; sig?: string; refused?: string }[];
  /** S6: the plan card this turn staged or changed, as the server saved it. */
  plan?: Plan;
  /** S6: the tool steps this turn took ("Read the overview"). */
  steps?: EumaeStep[];
  /** S6: an item the model asked to open. */
  open?: Opened;
  /** Where the answer came from, when Google Search grounded it. */
  sources: { uri: string; title: string }[];
  /** The person tapped Stop: `text` is what had arrived, kept as the reply. */
  stopped?: boolean;
}

/** One sentence for a response that is not a stream.
 *
 *  A 401 is the one case this side knows better than the server: it means the
 *  account on this device is not signed in any more, and the door back is the
 *  sign-in form. Everything else is the server's own sentence, passed through as
 *  written. */
interface Refusal {
  error: string;
  code?: string;
  refillsAt?: string;
}

async function refusal(response: Response): Promise<Refusal> {
  let said = '';
  let code: string | undefined;
  let refillsAt: string | undefined;
  try {
    const body: unknown = await response.json();
    const o = body as { error?: unknown; code?: unknown; refillsAt?: unknown } | null;
    if (typeof o?.error === 'string') said = o.error;
    if (typeof o?.code === 'string') code = o.code;
    if (typeof o?.refillsAt === 'string') refillsAt = o.refillsAt;
  } catch {
    /* Not JSON — a proxy's error page, or no body at all. */
  }
  if (response.status === 401) return { error: SIGNED_OUT };
  /* The code and refill moment ride along only when the server sent them: a
     429 `usage_exhausted` is a different screen than a failed reply, and the
     reader (src/screens/ChatScreen.tsx) branches on the code. */
  if (said) return { error: said, ...(code ? { code } : {}), ...(refillsAt ? { refillsAt } : {}) };
  if (response.status === 404) return { error: NO_SERVER };
  return { error: UNKNOWN_FAILURE };
}

/** Post one turn, and call `onText` with the reply so far as each piece lands.
 *
 *  `onText` is handed the whole text each time rather than the new piece: a
 *  caller drawing the bubble wants to replace what it shows, not to concatenate
 *  and disagree with this file about the order things arrived in. The token is
 *  asked for here, at the moment of sending, because the library refreshes an
 *  expiring one in the background — a copy kept anywhere else would be the stale
 *  one exactly when it matters (auth.ts:225). */
/** Pull the source list out of Gemini's grounding metadata. Title + domain:
 *  the title is what the page calls itself, the domain is where it lives —
 *  a real page reads as a source, a bare domain reads as a URL. Dedup by
 *  domain (three nih.gov pages still read as one source), keeping the first
 *  title seen. Missing/blank titles fall back to the domain, never to nothing.
 *
 *  Belt + braces with the server (cleanGrounding + redirect resolution):
 *  only http(s) web pages become chips, and any chunk still sitting on a
 *  Google/Vertex redirect host is dropped — the search *method* is never a
 *  page, even if a redirect failed to resolve. */
const CHROME_TITLE = /vertex\s*ai\s*search|google\s*search|^search\s*results?$/i;
const REDIRECT_HOST = /vertexaisearch|googleusercontent|^google\./i;

export function extractSources(grounding: unknown): Reply['sources'] {
  const out: Reply['sources'] = [];
  const chunks = (grounding as { groundingChunks?: { web?: { uri?: string; title?: string } }[] })
    ?.groundingChunks;
  if (!Array.isArray(chunks)) return out;
  const seenDomains = new Set<string>();
  for (const c of chunks) {
    const uri = c?.web?.uri;
    if (!uri || !/^https?:\/\//i.test(uri)) continue;
    let domain = '';
    try {
      domain = new URL(uri).hostname.replace(/^www\./, '');
    } catch {
      continue;
    }
    /* Unresolved redirect host — the server follows these to the real page,
       but if one arrives unresolved it is the search path, not the site. */
    if (REDIRECT_HOST.test(domain)) continue;
    if (seenDomains.has(domain)) continue;
    seenDomains.add(domain);
    const title = c?.web?.title?.trim();
    if (title && CHROME_TITLE.test(title)) continue;
    out.push({ uri, title: title || domain });
  }
  return out;
}

/** Said under a reply the person stopped before any word arrived. */
const STOPPED = 'Stopped.';

/** What a stopped turn hands back: the words so far are the reply, and it is
 *  not a failure (no red row, no "cut short"). */
function stoppedReply(text: string): Reply {
  return { ok: !!text, text, error: text ? null : STOPPED, call: null, sources: [], stopped: true };
}

export async function streamChat(
  body: ApiChatBody,
  onText: (full: string) => void,
  signal?: AbortSignal,
): Promise<Reply> {
  if (signal?.aborted) return stoppedReply('');
  let token: string | null = null;
  try {
    token = await accessToken();
  } catch {
    /* A build with no sign-in configured answers null rather than throwing; a
       throw here is the library failing to load, and the request below reports
       that honestly as unreachable. */
    token = null;
  }

  let response: Response;
  try {
    response = await fetch('/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch {
    if (signal?.aborted) return stoppedReply('');
    return { ok: false, text: '', error: UNREACHABLE, call: null, sources: [] };
  }

  if (!response.ok || !response.body) {
    return { ok: false, text: '', ...(await refusal(response)), call: null, sources: [] };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let failure: string | null = null;
  let failureCode: string | undefined;
  let failureRefillsAt: string | undefined;
  let call: Reply['call'] = null;
  const calls: NonNullable<Reply['calls']> = [];
  let sources: Reply['sources'] = [];
  let plan: Plan | undefined;
  let steps: EumaeStep[] | undefined;
  let open: Opened | undefined;

  /** One frame into the running state on the left. */
  const apply = (frame: string) => {
    const event = parseEvent(frame);
    if (!event) return;
    if (event.kind === 'text') {
      text += event.text;
      onText(text);
    } else if (event.kind === 'call') {
      call = call ?? { name: event.name, args: event.args };
      calls.push({ name: event.name, args: event.args, ...(event.sig ? { sig: event.sig } : {}) });
    } else if (event.kind === 'refused') {
      call = call ?? { name: event.name, args: event.args };
      calls.push({ name: event.name, args: event.args, refused: event.error, ...(event.sig ? { sig: event.sig } : {}) });
    } else if (event.kind === 'error') {
      failure = event.message;
      if (event.code) failureCode = event.code;
      if (event.refillsAt) failureRefillsAt = event.refillsAt;
    } else if (event.kind === 'grounding') {
      sources = extractSources(event.grounding);
    } else if (event.kind === 'plan') {
      plan = event.plan;
    } else if (event.kind === 'steps') {
      steps = event.steps;
    } else if (event.kind === 'open') {
      open = event.open;
    }
  };

  const finish = (ok: boolean, err: string | null): Reply => ({
    ok,
    text,
    error: err,
    ...(failureCode ? { code: failureCode } : {}),
    ...(failureRefillsAt ? { refillsAt: failureRefillsAt } : {}),
    call,
    calls,
    ...(plan ? { plan } : {}),
    ...(steps ? { steps } : {}),
    ...(open ? { open } : {}),
    sources,
  });

  /* Stop: the fetch's signal cancels the body, so the read below throws (or
     ends) and the loop leaves with the words that had arrived. */
  try {
    for (;;) {
      if (signal?.aborted) break;
      const step = await reader.read();
      if (step.done) break;
      const read = takeEvents(buffer + decoder.decode(step.value, { stream: true }));
      buffer = read.rest;
      for (const frame of read.frames) apply(frame);
    }
  } catch {
    if (signal?.aborted) return stoppedReply(text);
    /* The stream threw — a dropped connection, or a body that stopped early.
       What arrived is kept: a partial reply read aloud would be worse than none,
       but a partial reply *shown* with a sentence about it is not. */
    return { ok: false, text, error: CUT_SHORT, call, calls, sources: [] };
  }
  if (signal?.aborted) {
    try {
      await reader.cancel();
    } catch {
      /* Already closed. */
    }
    return stoppedReply(text);
  }
  /* The last frame, if the response ended without its trailing blank line. */
  if (buffer.trim()) apply(buffer);

  /* A reply that is only tool calls is not empty: the loop answers them. */
  if (!failure && !text && !calls.length) failure = EMPTY;
  return finish(!failure, failure);
}
