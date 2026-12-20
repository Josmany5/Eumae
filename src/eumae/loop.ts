/* One Eumae turn, with tools.
 *
 *  send → the model answers with words and/or tool calls → the dispatcher
 *  runs the reads and stages the writes → the answers go back to the model →
 *  repeat until it only talks (at most MAX_ROUNDS). The person sees the words
 *  stream, a small row per step, and — when something would change — one plan
 *  card at the end, which nothing runs until they tap Approve. */

import { humanTimes } from './registry';
import { streamChat, type Reply } from '../chat';
import { flushNow } from '../sync';
import type { ApiChatBody } from '../request';
import { continuePlan, dispatch, newPlan, refused, type CallOutcome, type Plan } from './dispatcher';
import type { Opened } from './registry';

const MAX_ROUNDS = 6;

export interface EumaeStep {
  label: string;
  ok: boolean;
}

export interface EumaeReply extends Reply {
  /** Present only when the turn staged at least one change. */
  plan?: Plan;
  steps: EumaeStep[];
  /** The last open_item the model asked for. */
  open?: Opened;
}

type Part = Record<string, unknown>;

/** Swap the plain opening for Eumae's own, and say where the person is.
 *
 *  The settings (mode, role, thinking, language, the clock) already travel as
 *  values in `prompt`, and so does where they are: the server composes the
 *  instructions and builds the state of the app itself from the person's own
 *  rows (S5, api/_state.ts), so nothing here writes that block any more.
 *
 *  What still rides in `context` is what the room put in for this turn (a
 *  page's code, a hint). The tool list is not sent either: since S3a the
 *  server builds it from this spec (api/_prompts.ts, toolsFor), so a "make me
 *  a thing" turn gets none because its context carries THING_TURN, and
 *  nothing the browser says can widen or invent a tool. */
export function withEumae(body: ApiChatBody, where: string): ApiChatBody {
  const spec = body.data.prompt;
  return {
    ...body,
    data: {
      ...body.data,
      prompt: { ...spec, base: 'eumae', where },
    },
  };
}

/** `open0` is the card still waiting in this thread, if any: this turn adds to
 *  it (or drops lines from it) instead of starting a new one (his call, Oct 19). */
export async function runEumaeTurn(body: ApiChatBody, where: string, onText: (full: string) => void, open0?: Plan): Promise<EumaeReply> {
  /* The server builds the state of the app from the account's rows (S5), so
     anything typed a second ago has to be saved up there before the turn asks.
     A save that cannot finish does not stop the turn: it runs on the last
     state the account has. */
  try {
    await flushNow();
  } catch {
    /* Could not save — the turn goes on with what the server already holds. */
  }
  const base = withEumae(body, where);
  const heard = [...body.data.conversationHistory.filter((m) => m.role === 'user').map((m) => m.content), body.data.message].join('\n');
  const plan = open0 && open0.status === 'pending' ? continuePlan(open0) : newPlan();
  const before = JSON.stringify(plan.steps);
  const steps: EumaeStep[] = [];
  const tail: { role: 'model' | 'user'; parts: Part[] }[] = [];
  const said: string[] = [];
  let sources: Reply['sources'] = [];
  let open: Opened | undefined;
  const show = (cur: string) => onText(humanTimes([...said, cur].filter((x) => x.trim()).join('\n\n')));

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = await streamChat({ ...base, data: { ...base.data, ...(tail.length ? { tail } : {}) } }, show);
    if (reply.text.trim()) said.push(reply.text.trim());
    if (reply.sources.length) sources = reply.sources;
    const calls = reply.calls ?? [];
    if (!reply.ok || !calls.length) {
      return finish(reply, said, sources, plan, steps, open, JSON.stringify(plan.steps) !== before);
    }
    /* A call the server screened out arrives marked `refused` (S3a): it is not
       dispatched — the server already said no — but it still gets its answer
       in the tail, word for word, so the model can fix it. Calls are answered
       in the order they came, one at a time, so the card's steps keep order. */
    const outcomes: CallOutcome[] = [];
    for (const c of calls) {
      if (c.refused) outcomes.push(refused(c.name, c.refused));
      else outcomes.push(...dispatch([{ name: c.name, args: c.args }], plan, heard));
    }
    for (const o of outcomes) {
      steps.push({ label: o.label, ok: o.ok });
      if (o.open) open = o.open;
    }
    tail.push({
      role: 'model',
      parts: [
        ...(reply.text ? [{ text: reply.text }] : []),
        ...calls.map((c) => ({ functionCall: { name: c.name, args: c.args }, ...(c.sig ? { thoughtSignature: c.sig } : {}) })),
      ],
    });
    tail.push({ role: 'user', parts: outcomes.map((o) => ({ functionResponse: { name: o.name, response: o.response } })) });
  }
  return finish(
    { ok: true, text: '', error: null, call: null, calls: [], sources },
    said.length ? said : ['I went around too many times on that one. Here is where I got to.'],
    sources,
    plan,
    steps,
    open,
    JSON.stringify(plan.steps) !== before,
  );
}

function finish(reply: Reply, said: string[], sources: Reply['sources'], plan: Plan, steps: EumaeStep[], open: Opened | undefined, changed: boolean): EumaeReply {
  let text = humanTimes(said.join('\n\n'));
  /* Only a card this turn changed rides the reply; an untouched open card stays where it is. */
  const staged = changed;
  if (staged && !text) text = plan.steps.length ? 'Here is the plan. Approve it on the card and I will make it.' : 'Took that off. The card is empty now.';
  const ok = reply.ok || (staged && !!text);
  return {
    ...reply,
    ok,
    text,
    error: ok ? null : reply.error,
    sources,
    steps,
    ...(staged ? { plan } : {}),
    ...(open ? { open } : {}),
  };
}
