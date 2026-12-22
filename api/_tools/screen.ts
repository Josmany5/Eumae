/* Screening a tool call on the server (S3a).
 *
 *  The catalog and the form checker are small and pure, and both now live on
 *  the server's side of the boundary (catalog.ts imports only ./schema), so the
 *  endpoint can refuse a call before it ever reaches the app: a name that is
 *  not a tool, a form that does not fit, a date or time it cannot read. This is
 *  the same order the dispatcher checks in, with the same sentences, so a
 *  refusal reads identically whether the server or the app said it — what is
 *  NOT here is the dispatcher's own verify, because that needs the stores.
 *
 *  The server does not act on the answer alone: it relays the call anyway, with
 *  the refusal beside it (api/ai.ts -> the `refused` frame), so an old tab that
 *  knows no such frame still goes to the dispatcher and gets the same sentence
 *  back, and a new one skips dispatch and tells the model what was wrong.
 *  Nothing here throws to the caller. */

import { DROP_LINES, getMeta } from './catalog.js';
import { check } from './schema.js';
import { resolveWhen } from './when.js';

export type Screen = { ok: true } | { ok: false; error: string };

/** Would the dispatcher accept this call's shape? `name` as the model sent it,
 *  `args` as it sent them (dates and times still in words are resolved here
 *  first, exactly as dispatcher.ts does, so "tomorrow" passes the form check). */
export function screenCall(name: string, args: Record<string, unknown>, now?: Date): Screen {
  const clean = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  /* `drop_plan_lines` is not in the catalog — it edits the open card — and the
     dispatcher checks it by hand; so does this, with the same sentence. */
  if (name === DROP_LINES) {
    const nums = Array.isArray(clean.lines) ? (clean.lines as unknown[]).map(Number) : [];
    if (!nums.some((n) => Number.isInteger(n))) {
      return { ok: false, error: `The ${DROP_LINES} call was malformed: Give the card line numbers to drop. Nothing was done; fix it and call again.` };
    }
    return { ok: true };
  }
  const meta = getMeta(name);
  if (!meta) {
    return { ok: false, error: `There is no tool called "${name}". Use only the tools you were given.` };
  }
  /* Dates and times in the person's words become real values here, by code
     (when.ts); Eumae never does calendar maths. */
  const when = resolveWhen(meta.params, clean, 'args', now);
  if (when.error) {
    return { ok: false, error: `Nothing was done. ${when.error} Then call again with what they say.` };
  }
  const formErr = check(meta.params, when.value);
  if (formErr) {
    return { ok: false, error: `The ${name} call was malformed: ${formErr} Nothing was done; fix it and call again.` };
  }
  return { ok: true };
}