/* One Eumae turn, from the browser's side (S6).
 *
 *  This used to be the whole round loop: post to the model, relay its tool
 *  calls, run them against the device's copy of the app, send the answers back,
 *  repeat, then build a plan card. Since S6 the server runs every round on the
 *  caller's own rows (api/_tools/turn.ts) and writes the plan to `plans`; the
 *  browser only sends the turn and draws what comes back. All this does now:
 *
 *   1. save what was typed a moment ago, so the server's turn sees it
 *      (flushNow; if the save cannot finish the turn runs on the last state);
 *   2. say where in the app the person is (withEumae) and which chat and card
 *      this turn belongs to (threadId, planId) — plain values the server checks;
 *   3. post once and hand back the reply, with the plan, steps and any item to
 *      open carried on it from the stream's frames (src/chat.ts). */

import { streamChat, type Reply } from '../chat';
import { flushNow } from '../sync';
import type { ApiChatBody } from '../request';
import type { EumaeStep, Opened, Plan } from './plan';

export interface EumaeReply extends Reply {
  /** Present only when the turn staged or changed a plan. */
  plan?: Plan;
  steps: EumaeStep[];
  /** The last open_item the model asked for. */
  open?: Opened;
}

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

/** Which chat this turn is in, and the card it may be adding to. */
export interface TurnPlace {
  threadId?: string | null;
  openPlanId?: string | null;
  /** Stop: aborting it cancels the request and keeps the words so far. */
  signal?: AbortSignal;
}

/** One turn: flush, post, hand back what arrived. */
export async function runEumaeTurn(
  body: ApiChatBody,
  where: string,
  onText: (full: string) => void,
  place: TurnPlace = {},
): Promise<EumaeReply> {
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
  const reply = await streamChat(
    {
      ...base,
      data: {
        ...base.data,
        ...(place.threadId ? { threadId: place.threadId } : {}),
        ...(place.openPlanId ? { planId: place.openPlanId } : {}),
      },
    },
    onText,
    place.signal,
  );
  return { ...reply, steps: reply.steps ?? [] };
}
