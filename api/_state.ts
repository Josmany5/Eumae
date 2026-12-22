import { fillScope, loadRows, STATE_KINDS } from './_tools/rows.js';
import { getTasks } from '../src/tasks.js';
import { getEvents, ymd } from '../src/events.js';
import { isOverdue, toConfirm } from '../src/due.js';
import { getGoals, isActiveGoal } from '../src/goals.js';
import { getProjects } from '../src/projects.js';
import { getNotes } from '../src/notes.js';

/* Eumae's notes about the turn (S5).
 *
 * Until S5 the browser built this block (src/eumae/prompt.ts, currentState)
 * from its own copy of the app's data and sent it as turn context, so the
 * server had to take the caller's word for what the person's day looked like.
 * Now the server reads the caller's own `items` rows and builds the same block.
 *
 * The read runs as the caller (callerClient: the anon key plus the request's
 * own token), so row-level security is what limits it to their rows. The rows
 * are laid into this request's storage scope (S3b: api/_scope.ts) under the
 * keys the browser keeps, and the app's own readers do the counting — the same
 * functions the device used, so the words and numbers are the same.
 *
 * The clock in the line ("Today is …, 7:04 PM, timezone …") is the person's,
 * sent as values (api/_prompts.ts: today, mins, tz) and put back together
 * here; a Date built from those values carries the person's local date and
 * time in its local fields whatever timezone the server runs in, so "overdue"
 * and "did you attend?" are decided on the person's clock, never UTC's. */

/** Minutes past local midnight is 0..1439. */
const MAX_MINS = 24 * 60 - 1;

export interface StateSpec {
  today?: unknown;
  mins?: unknown;
  tz?: unknown;
  where?: unknown;
}

/** The CURRENT STATE block for one turn, in the same words the browser's
 *  currentState(where) used, from the stores in the active scope. */
export function stateText(now: Date, tz: string, where?: string): string {
  const t = ymd(now);
  const day = now.toLocaleDateString('en-US', { weekday: 'long' });
  const tm = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const tasks = getTasks();
  const open = tasks.filter((x) => !x.d);
  const overdue = open.filter((x) => isOverdue(x, now)).length;
  const unasked = toConfirm(now).length;
  return `

# CURRENT STATE (this turn)
- Today is ${t} (${day}), ${tm}, timezone ${tz}.${where ? `\n- The person is on: ${where}.` : ''}
- They have ${open.length} open tasks (${overdue} overdue)${unasked ? `, ${unasked} past event${unasked === 1 ? '' : 's'} waiting on "Did you attend?" (never assume they went)` : ''}, ${getEvents().length} events, ${getGoals().filter(isActiveGoal).length} active goals, ${getProjects().length} projects, ${getNotes().length} notes.`;
}

/* The person's clock, from the values the spec carries — or null when they
 * are missing (a tab from before S5 keeps sending its own state text) or
 * malformed. Everything is re-checked here as well as in composePrompt. */
export function clockOf(spec: StateSpec): { now: Date; tz: string; where?: string } | null {
  if (typeof spec.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(spec.today)) return null;
  if (typeof spec.mins !== 'number' || !Number.isInteger(spec.mins) || spec.mins < 0 || spec.mins > MAX_MINS) return null;
  if (typeof spec.tz !== 'string' || !spec.tz.trim() || spec.tz.length > 60 || /[\r\n\u27E6\u27E7]/.test(spec.tz)) return null;
  const [y, m, d] = spec.today.split('-').map(Number);
  const now = new Date(y, m - 1, d, Math.floor(spec.mins / 60), spec.mins % 60, 0, 0);
  if (now.getFullYear() !== y || now.getMonth() !== m - 1 || now.getDate() !== d) return null;
  const where =
    typeof spec.where === 'string' && spec.where.trim() && spec.where.length <= 40 && !/[\r\n\u27E6\u27E7]/.test(spec.where)
      ? spec.where.trim()
      : undefined;
  return { now, tz: spec.tz.trim(), ...(where ? { where } : {}) };
}

/** The CURRENT STATE block read from the stores in the active scope — for a
 *  tool turn, whose rows the loop already loaded (api/_tools/turn.ts). '' when
 *  the spec carries no clock. */
export function stateFromScope(spec: StateSpec): string {
  const clock = clockOf(spec);
  if (!clock) return '';
  return stateText(clock.now, clock.tz, clock.where);
}

/** The CURRENT STATE block for this turn, from the caller's own rows — '' when
 *  the spec carries no clock, and '' (logged) when the rows cannot be read: a
 *  turn still runs without it rather than not at all. */
export async function readState(token: string, callerId: string, spec: StateSpec): Promise<string> {
  const clock = clockOf(spec);
  if (!clock) return '';
  try {
    const rows = await loadRows(token, callerId, STATE_KINDS);
    fillScope(rows, STATE_KINDS);
    return stateText(clock.now, clock.tz, clock.where);
  } catch (e) {
    console.error('State read failed:', e instanceof Error ? e.message : e);
    return '';
  }
}
