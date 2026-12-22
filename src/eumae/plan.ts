/* The plan vocabulary — the one piece of Eumae's tools the browser still holds
 * (S7).
 *
 *  Everything that describes a tool to the model (catalog.ts) or runs one
 *  (registry.ts, dispatcher.ts) lives under api/_tools/ now, because the server
 *  is the side that runs them and the browser must not carry their words in
 *  its bundle. What the browser still draws is the plan card, and drawing it
 *  needs these names: a plan, its steps and lines, what a step touched, the
 *  step rows, and the two pure helpers the chat uses to fold a plan into the
 *  history and to keep only a turn's own lines when the old card was decided
 *  mid-answer. Types erase at build; the helpers are plain functions over the
 *  plan object and touch no store. */

export type ItemKind = 'task' | 'event' | 'goal' | 'project' | 'note';

export interface PlanLine {
  kind: 'Task' | 'Event' | 'Goal' | 'Project' | 'Note' | 'List' | 'Subtask' | 'Checklist line' | 'Milestone' | 'Phase' | 'Link' | 'Chat' | 'Attendance' | 'File' | 'Folder' | 'Trash' | 'Version' | 'Skin';
  verb: 'Create' | 'Edit' | 'Complete' | 'Reopen' | 'Tick' | 'Untick' | 'Remove' | 'Move' | 'Add' | 'Log' | 'Link' | 'Unlink' | 'Delete' | 'Skip' | 'Rename' | 'Mark' | 'Pin' | 'Duplicate' | 'Restore' | 'Empty' | 'Favorite' | 'Unfavorite' | 'Set';
  text: string;
  detail?: string;
  /** What Eumae filled in herself, in plain words ("due date, 30 min"). */
  guess?: string;
}

/** Where a read item can be opened on screen. */
export interface Opened {
  k: 'task' | 'event' | 'goal';
  id: string;
}

/** A step that runs on the device after the server approved the plan — the
 *  skin, the project pin, a chat download, opening an item. The server checks
 *  it; the browser applies it and the receipt says "on this device". */
export interface DeviceAct {
  act: 'skin' | 'pin' | 'download' | 'open';
  id?: string;
  skin?: string;
  kind?: 'task' | 'event' | 'goal';
}

export interface PlanStep {
  name: string;
  args: Record<string, unknown>;
  lines: PlanLine[];
  danger: boolean;
  /** Added in the latest turn (the card marks these "new" when older lines sit beside them). */
  fresh?: boolean;
}

export type PlanStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled' | 'undone';

export interface Plan {
  id: string;
  steps: PlanStep[];
  status: PlanStatus;
  /** After it ran: one sentence per step, and what can be opened. */
  receipt?: { summary: string; ok: boolean }[];
  touched?: { kind: ItemKind; id: string; title: string }[];
  error?: string;
  ranAt?: number;
  /** Device acts the approved plan asked for (S7). */
  device?: DeviceAct[];
}

/** One row in the steps line under a reply ("Read the overview"). */
export interface EumaeStep {
  label: string;
  ok: boolean;
}

/* ───────────── the plan card, as numbered lines ───────────── */

/** The card list as numbered lines, with where each sits in its step. */
export function cardLines(plan: Plan): { step: number; line: number; text: string }[] {
  const out: { step: number; line: number; text: string }[] = [];
  plan.steps.forEach((st, si) =>
    st.lines.forEach((l, li) => out.push({ step: si, line: li, text: `${l.verb} ${l.kind.toLowerCase()}: ${l.text}${l.detail ? ` (${l.detail})` : ''}` })),
  );
  return out;
}

/** The person decided the old card while Eumae was answering: keep only what
 *  this turn added, as a card of its own. */
export function detachFresh(plan: Plan): Plan | null {
  const steps = plan.steps.filter((st) => st.fresh);
  return steps.length ? { id: newPlanId(), steps, status: 'pending' } : null;
}

export function newPlanId(): string {
  return `plan${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** How a finished plan is told back to Eumae on the next turn, so she knows
 *  what exists now without guessing. */
export function planNote(plan: Plan): string {
  if (plan.status === 'done') return `[Plan approved and done: ${(plan.receipt ?? []).map((r) => r.summary).join('; ')}. Ids: ${(plan.touched ?? []).map((t) => `${t.kind} ${t.id} "${t.title}"`).join(', ')}]`;
  if (plan.status === 'failed') return `[Plan failed, nothing changed: ${plan.error}]`;
  if (plan.status === 'cancelled') return '[The person cancelled that plan. Nothing was changed.]';
  if (plan.status === 'undone') return '[The person approved that plan, then undid it. Nothing from it remains.]';
  const ls = cardLines(plan);
  return `[Plan card STILL WAITING for approval, nothing made yet. It holds: ${ls.map((l, i) => `${i + 1}. ${l.text}`).join('; ')}. Anything new you stage is ADDED to this same card; never stage these lines again. To change or remove a line, use drop_plan_lines (then stage the corrected one).]`;
}
