import { callerClient } from '../_caller.js';
import type { Plan, PlanStatus, PlanStep } from '../../src/eumae/plan.js';
import type { ChangedRow } from './rows.js';

/* Plans on the server (S7): a staged plan is a row in `public.plans`
 * (supabase/003_plans.sql), and approving, cancelling or undoing one is a
 * conditional update of that row.
 *
 *  Every read and write here goes through callerClient — the request's own
 *  token — so row-level security (own_rows: user_id = auth.uid()) is the wall
 *  that keeps one person's plan out of another's reach, and every query also
 *  names user_id = the caller, belt to that brace. A plan is only ever used for
 *  the thread it was staged in: the open plan a turn picks up must carry the
 *  caller's own user id AND, when both are known, the turn's own thread id.
 *
 *  Statuses: pending → running → done | failed; pending → cancelled; done →
 *  undone. `running` is written by an approve that has claimed the plan with a
 *  conditional update (`where status = 'pending'`), so a double tap finds no
 *  row to claim and runs once. */

export interface PlanRow {
  id: string;
  user_id: string;
  thread_id: string | null;
  steps: PlanStep[];
  before: ChangedRow[] | null;
  status: PlanStatus;
  error?: string | null;
  receipt?: { summary: string; ok: boolean }[] | null;
  touched?: Plan['touched'] | null;
  ran_at?: string | null;
}

const COLUMNS = 'id,user_id,thread_id,steps,before,status,error,receipt,touched,ran_at';

/** A stored row as the plan the browser draws. */
export function planFromRow(row: PlanRow): Plan {
  return {
    id: row.id,
    steps: Array.isArray(row.steps) ? row.steps : [],
    status: row.status,
    ...(row.receipt ? { receipt: row.receipt } : {}),
    ...(row.touched ? { touched: row.touched } : {}),
    ...(row.error ? { error: row.error } : {}),
    ...(row.ran_at ? { ranAt: Date.parse(row.ran_at) || undefined } : {}),
  };
}

/** One plan of the caller's, or null — another person's id finds nothing. */
export async function readPlan(token: string, callerId: string, id: string): Promise<PlanRow | null> {
  const { data, error } = await callerClient(token)
    .from('plans')
    .select(COLUMNS)
    .eq('id', id)
    .eq('user_id', callerId)
    .single();
  if (error || !data) return null;
  return data as PlanRow;
}

/** The card still waiting for this turn: the one the browser named, or the
 *  caller's pending plan for this thread. A plan whose user is not the caller,
 *  or whose thread is not this turn's thread, is never picked up. */
export async function loadOpenPlan(token: string, callerId: string, planId?: string, threadId?: string): Promise<Plan | null> {
  let row: PlanRow | null = null;
  if (planId) row = await readPlan(token, callerId, planId);
  if (!row && threadId) {
    const { data, error } = await callerClient(token)
      .from('plans')
      .select(COLUMNS)
      .eq('user_id', callerId)
      .eq('thread_id', threadId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1);
    if (!error && Array.isArray(data) && data[0]) row = data[0] as PlanRow;
  }
  if (!row) return null;
  if (row.user_id !== callerId) return null;
  if (threadId && row.thread_id && row.thread_id !== threadId) return null;
  if (row.status !== 'pending') return null;
  return planFromRow(row);
}

/** A new staged plan. Its id comes from the plan itself (`plan…`), so the
 *  browser's card and the row are the same plan. */
export async function insertPlan(token: string, callerId: string, plan: Plan, threadId?: string): Promise<void> {
  const { error } = await callerClient(token)
    .from('plans')
    .insert({ id: plan.id, user_id: callerId, thread_id: threadId ?? null, steps: plan.steps, status: plan.status });
  if (error) throw new Error(error.message);
}

/** Change a still-pending plan's steps. False when it was decided while the
 *  turn was answering — the caller then keeps only this turn's fresh lines. */
export async function updatePlanSteps(token: string, callerId: string, id: string, steps: PlanStep[]): Promise<boolean> {
  const { data, error } = await callerClient(token)
    .from('plans')
    .update({ steps })
    .eq('id', id)
    .eq('user_id', callerId)
    .eq('status', 'pending')
    .select('id');
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

/** Claim a plan: one conditional update from a status it still holds. Returns
 *  the row as updated, or null when nothing matched (already taken). */
export async function claimPlan(
  token: string,
  callerId: string,
  id: string,
  from: PlanStatus,
  patch: Record<string, unknown>,
): Promise<PlanRow | null> {
  const { data, error } = await callerClient(token)
    .from('plans')
    .update(patch)
    .eq('id', id)
    .eq('user_id', callerId)
    .eq('status', from)
    .select(COLUMNS);
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data[0] ? (data[0] as PlanRow) : null;
}

/** Record how a plan ended (done, failed, cancelled). */
export async function finishPlan(token: string, callerId: string, id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await callerClient(token).from('plans').update(patch).eq('id', id).eq('user_id', callerId);
  if (error) throw new Error(error.message);
}
