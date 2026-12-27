import { accessToken } from './auth';
import { getTasks, getLists, restoreTasks } from './tasks';
import { getEvents, restoreEvents } from './events';
import { getGoals, restoreGoals } from './goals';
import { getProjects, getPinnedProjectId, restoreProjects, setPinnedProjectId } from './projects';
import { getNotes, restoreNotes } from './notes';
import { getLibFilesRaw, restoreLibFiles, restoreLibSettings } from './library';
import { getThreads, restoreThreads, downloadThread } from './threads';
import { setSkin } from './skin';
import { setFocus } from './focus';
import type { DeviceAct, Plan } from './eumae/plan';

/* Approving, cancelling and undoing a plan, from the browser (S7).
 *
 *  Before S7 the plan card ran the steps itself on the device and wrote rows
 *  through the browser's registry. Now the server decides (api/act.ts): this
 *  posts the plan's id, and the answer carries the plan as it ended plus the
 *  rows that changed — applied here through the same restore functions sync
 *  uses, so the screen is right immediately, and the four device acts (skin,
 *  pin, a chat download, opening an item) applied on the device that asked.
 *
 *  Every failure comes back as one sentence and nothing is applied. */

export interface ActRow {
  kind: string;
  id: string;
  data: unknown;
  deleted: boolean;
}

export interface ActResult {
  ok: boolean;
  plan?: Plan;
  rows: ActRow[];
  device: DeviceAct[];
  error: string | null;
}

const UNREACHABLE = 'Could not reach the server. Check the connection and try again.';
const SIGNED_OUT = 'Sign in to change this plan.';
const UNKNOWN = 'That didn’t go through. Nothing changed.';

/** Apply rows the server wrote to the device's stores, through the existing
 *  restore functions. A row the server deleted is dropped from the list. */
export function applyRows(rows: ActRow[]): void {
  const byKind = new Map<string, ActRow[]>();
  for (const r of rows) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r]);
  for (const [kind, mine] of byKind) {
    if (kind === 'library') {
      const one = mine[0];
      if (one) restoreLibSettings(one.data);
      continue;
    }
    const table: Record<string, { read: () => unknown[]; restore: (v: unknown[]) => void }> = {
      task: { read: () => getTasks(), restore: (v) => restoreTasks({ tasks: v as never[], lists: getLists() }) },
      taskList: { read: () => getLists(), restore: (v) => restoreTasks({ tasks: getTasks(), lists: v as never[] }) },
      note: { read: () => getNotes(), restore: (v) => restoreNotes(v as never[]) },
      event: { read: () => getEvents(), restore: (v) => restoreEvents(v as never[]) },
      goal: { read: () => getGoals(), restore: (v) => restoreGoals(v as never[]) },
      project: { read: () => getProjects(), restore: (v) => restoreProjects({ projects: v as never[], pin: getPinnedProjectId() }) },
      thread: { read: () => getThreads(), restore: (v) => restoreThreads(v as never[]) },
      file: { read: () => getLibFilesRaw(), restore: (v) => restoreLibFiles(v) },
    };
    const def = table[kind];
    if (!def) continue;
    const list = def.read().slice();
    for (const r of mine) {
      const i = list.findIndex((x) => String((x as { id: unknown }).id) === r.id);
      if (r.deleted) {
        if (i >= 0) list.splice(i, 1);
      } else if (i >= 0) {
        list[i] = r.data;
      } else {
        list.push(r.data);
      }
    }
    def.restore(list);
  }
}

/** The four device acts a plan can carry: applied here, after the server has
 *  decided them. */
export function applyDeviceActs(acts: DeviceAct[] | undefined): void {
  for (const a of acts ?? []) {
    if (a.act === 'skin') setSkin(a.skin === 'yc' ? 'yc' : null);
    else if (a.act === 'pin' && a.id) setPinnedProjectId(a.id);
    else if (a.act === 'download' && a.id) downloadThread(a.id);
    else if (a.act === 'open' && a.id && a.kind) setFocus({ k: a.kind, id: a.id });
  }
}

/** Post one decision and read the answer; never throws. */
export async function actOnPlan(action: 'approve' | 'cancel' | 'undo', planId: string): Promise<ActResult> {
  const fail = (error: string): ActResult => ({ ok: false, rows: [], device: [], error });
  let token: string | null = null;
  try {
    token = await accessToken();
  } catch {
    token = null;
  }
  let response: Response;
  try {
    response = await fetch('/api/act', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action, data: { planId } }),
    });
  } catch {
    return fail(UNREACHABLE);
  }
  if (!response.ok) {
    let said = '';
    try {
      const body: unknown = await response.json();
      if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
        said = (body as { error: string }).error;
      }
    } catch {
      /* Not JSON — a proxy's error page. */
    }
    if (response.status === 401) return fail(SIGNED_OUT);
    return fail(said || UNKNOWN);
  }
  try {
    const body = (await response.json()) as {
      plan?: Plan;
      rows?: ActRow[];
      device?: DeviceAct[];
      error?: string;
    };
    if (body.error) {
      return { ok: false, ...(body.plan ? { plan: body.plan } : {}), rows: [], device: [], error: body.error };
    }
    return {
      ok: true,
      ...(body.plan ? { plan: body.plan } : {}),
      rows: Array.isArray(body.rows) ? body.rows.filter((r) => r && typeof r.kind === 'string' && typeof r.id === 'string') : [],
      device: Array.isArray(body.device) ? body.device : [],
      error: null,
    };
  } catch {
    return fail(UNKNOWN);
  }
}
