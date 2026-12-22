import type { VercelRequest, VercelResponse } from '@vercel/node';
import { callerClient, callerToken, verifyCaller } from './_caller.js';
import { applyCors } from './_cors.js';
import { withRequestScope } from './_scope.js';
import { claimPlan, finishPlan, planFromRow, readPlan } from './_tools/plans.js';
import { diffScope, fillScope, loadRows, RowsTooBigError, snapshotScope, writeRows, restoreRows, type ChangedRow } from './_tools/rows.js';
import { executePlan } from './_tools/dispatcher.js';
import { currentScope } from '../src/storage.js';
import type { Plan, PlanStep } from '../src/eumae/plan.js';

/* /api/act — the person's decision on a plan card (S7).
 *
 *  Approve, cancel and undo a plan by its id. Every query runs as the caller
 *  (callerClient: the anon key plus the request's own token) and also names
 *  user_id = the caller, so another person's plan cannot be read, claimed or
 *  changed — row-level security is the wall and the filter is the belt.
 *
 *  Approve claims the plan with one conditional update (pending → running), so
 *  a double tap has nothing left to claim and the steps run once. Then the
 *  caller's rows are loaded into this request's scope, every step is checked
 *  AGAIN against those rows (a plan edited in the database is re-verified, and
 *  one that no longer holds is refused), the plan runs as one unit — any failing
 *  step writes nothing — and only what changed in the scope is written back to
 *  `items`, as the caller. One receipt is written per step. The four device
 *  acts (skin, pin, a chat download, opening an item) are decided here, write
 *  no row, and ride back to the browser to apply.
 *
 *  Undo puts back the `before` row snapshots the approve stored, so it works
 *  across devices for as long as the plan row lives. The screen still offers
 *  Undo only in the toast for that session.
 *
 *  A time limit ends like any other failure here: a plain sentence, and nothing
 *  written after it. */

const DEADLINE_MS = 30_000;

function deadlineMs(): number {
  const override = Number(process.env.ACT_DEADLINE_MS);
  return Number.isFinite(override) && override > 0 ? override : DEADLINE_MS;
}

const NOT_THERE = 'That plan is not there any more.';
const SLOW = 'That took longer than the server can hold a request open. Nothing was changed.';
const ROWS_TOO_BIG = 'That account has more items than one action can change right now. Nothing was changed.';
const WRITE_FAILED = 'The change could not be saved. Nothing was changed; try again.';
const DEVICE_STEPS = new Set(['set_skin', 'pin_project', 'download_chat', 'open_item']);

/** What the browser applies to its own stores: rows as they stand now, or that
 *  the row is gone. */
function clientRows(rows: ChangedRow[], undo = false): { kind: string; id: string; data: unknown; deleted: boolean }[] {
  return rows.map((r) =>
    undo
      ? { kind: r.kind, id: r.id, data: r.before ?? r.data, deleted: r.before === null }
      : { kind: r.kind, id: r.id, data: r.data === null ? r.before : r.data, deleted: r.data === null },
  );
}

/** One receipt per step the server ran; device steps say so. Never throws: a
 *  receipt that cannot be written is logged, not a failed plan. */
async function writeReceipts(token: string, callerId: string, steps: PlanStep[], ran: Plan): Promise<void> {
  try {
    const rows = steps.map((st, i) => ({
      user_id: callerId,
      action: st.name,
      actor: 'eumae',
      status: 'done',
      input: st.args as never,
      result: { summary: ran.receipt?.[i]?.summary ?? '', ...(DEVICE_STEPS.has(st.name) ? { onDevice: true } : {}) } as never,
    }));
    const { error } = await callerClient(token).from('receipts').insert(rows);
    if (error) console.error('Receipts not saved:', error.message);
  } catch (e) {
    console.error('Receipts not saved:', e instanceof Error ? e.message : e);
  }
}

async function respond(req: VercelRequest, res: VercelResponse): Promise<void> {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  let callerId: string | null;
  try {
    callerId = await verifyCaller(req);
  } catch {
    res.status(500).json({ error: 'Sign-in service is not configured' });
    return;
  }
  if (!callerId) {
    res.status(401).json({ error: 'Sign in required' });
    return;
  }
  const token = callerToken(req);
  const at = Date.now() + deadlineMs();

  const raw: unknown = req.body;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    res.status(400).json({ error: 'Unsupported request' });
    return;
  }
  const { action, data } = raw as { action?: unknown; data?: unknown };
  const planId = data && typeof data === 'object' && !Array.isArray(data) ? (data as { planId?: unknown }).planId : undefined;
  if (typeof action !== 'string' || typeof planId !== 'string' || !planId.trim() || planId.length > 80) {
    res.status(400).json({ error: 'Unsupported request' });
    return;
  }

  if (action === 'approve') {
    await approve(res, token, callerId, planId, at);
    return;
  }
  if (action === 'cancel') {
    await cancel(res, token, callerId, planId);
    return;
  }
  if (action === 'undo') {
    await undo(res, token, callerId, planId);
    return;
  }
  res.status(400).json({ error: 'Unsupported request' });
}

async function approve(res: VercelResponse, token: string, callerId: string, planId: string, at: number): Promise<void> {
  const row = await readPlan(token, callerId, planId);
  if (!row || row.user_id !== callerId) {
    res.status(404).json({ error: NOT_THERE });
    return;
  }
  /* Already decided (or being decided right now): answer with the plan as it
     stands. A double tap therefore runs the steps once — the second finds
     nothing left to claim. */
  if (row.status !== 'pending') {
    res.status(200).json({ plan: planFromRow(row) });
    return;
  }
  const claimed = await claimPlan(token, callerId, planId, 'pending', { status: 'running', decided_at: new Date().toISOString() });
  if (!claimed) {
    const now = await readPlan(token, callerId, planId);
    res.status(now ? 200 : 404).json(now ? { plan: planFromRow(now) } : { error: NOT_THERE });
    return;
  }
  const plan: Plan = { id: claimed.id, steps: Array.isArray(claimed.steps) ? claimed.steps : [], status: 'pending' };
  const fail = async (sentence: string, status = 200): Promise<void> => {
    try {
      await finishPlan(token, callerId, planId, { status: 'failed', error: sentence, ran_at: new Date().toISOString() });
    } catch (e) {
      console.error('Plan fail-mark failed:', e instanceof Error ? e.message : e);
    }
    res.status(status).json({ error: sentence, plan: { ...plan, status: 'failed', error: sentence, ranAt: Date.now() } });
  };

  /* The caller's own rows, into this request's scope. */
  try {
    const rows = await loadRows(token, callerId);
    fillScope(rows);
    currentScope().strict = true;
  } catch (e) {
    if (e instanceof RowsTooBigError) {
      await fail(ROWS_TOO_BIG, 413);
      return;
    }
    throw e;
  }
  if (Date.now() > at) {
    await fail(SLOW, 504);
    return;
  }

  const before = snapshotScope();
  /* Every step is checked again, right now, against these rows; any failure
     restores the scope so nothing is half-done (api/_tools/dispatcher.ts). */
  const ran = executePlan(plan);
  if (ran.status !== 'done') {
    await fail(ran.error ?? 'The plan failed. Nothing was changed.');
    return;
  }
  const changed = diffScope(before);
  try {
    await writeRows(token, callerId, changed);
  } catch (e) {
    console.error('Plan write failed:', e instanceof Error ? e.message : e);
    await fail(WRITE_FAILED, 502);
    return;
  }
  await writeReceipts(token, callerId, plan.steps, ran);
  try {
    await finishPlan(token, callerId, planId, {
      status: 'done',
      receipt: ran.receipt ?? [],
      touched: ran.touched ?? [],
      before: changed as never,
      ran_at: new Date().toISOString(),
    });
  } catch (e) {
    console.error('Plan done-mark failed:', e instanceof Error ? e.message : e);
  }
  res.status(200).json({ plan: ran, rows: clientRows(changed), device: ran.device ?? [] });
}

async function cancel(res: VercelResponse, token: string, callerId: string, planId: string): Promise<void> {
  const row = await readPlan(token, callerId, planId);
  if (!row || row.user_id !== callerId) {
    res.status(404).json({ error: NOT_THERE });
    return;
  }
  const claimed = await claimPlan(token, callerId, planId, 'pending', { status: 'cancelled', decided_at: new Date().toISOString() });
  if (!claimed) {
    const now = await readPlan(token, callerId, planId);
    res.status(now ? 200 : 404).json(now ? { plan: planFromRow(now) } : { error: NOT_THERE });
    return;
  }
  res.status(200).json({ plan: planFromRow(claimed) });
}

async function undo(res: VercelResponse, token: string, callerId: string, planId: string): Promise<void> {
  const row = await readPlan(token, callerId, planId);
  if (!row || row.user_id !== callerId) {
    res.status(404).json({ error: NOT_THERE });
    return;
  }
  if (row.status === 'undone') {
    res.status(200).json({ plan: planFromRow(row), rows: [] });
    return;
  }
  if (row.status !== 'done') {
    res.status(409).json({ error: 'Only a plan that ran can be undone.' });
    return;
  }
  const claimed = await claimPlan(token, callerId, planId, 'done', { status: 'undone' });
  if (!claimed) {
    const now = await readPlan(token, callerId, planId);
    res.status(now ? 200 : 404).json(now ? { plan: planFromRow(now), rows: [] } : { error: NOT_THERE });
    return;
  }
  const beforeRows = Array.isArray(claimed.before) ? claimed.before : [];
  try {
    await restoreRows(token, callerId, beforeRows);
  } catch (e) {
    console.error('Undo write failed:', e instanceof Error ? e.message : e);
    res.status(502).json({ error: 'Undo could not be saved. Try again.' });
    return;
  }
  res.status(200).json({ plan: planFromRow({ ...claimed, status: 'undone' }), rows: clientRows(beforeRows, true) });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  return withRequestScope(() => respond(req, res));
}
