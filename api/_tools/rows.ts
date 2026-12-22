import { callerClient } from '../_caller.js';
import { currentScope } from '../../src/storage.js';
import { emptyLibState } from '../../src/library.js';

/* The caller's own rows, on the server (S6).
 *
 *  The server runs the real registry, not a copy of it (the plan's decision A):
 *  before a tool turn it reads the caller's `items` rows into this request's
 *  storage scope (api/_scope.ts) — the same `eumae:*` keys the browser keeps —
 *  the registry reads and writes through the stores as it always has, and after
 *  an approved plan runs, what changed in the scope is written back to `items`
 *  as the caller: row-level security is what decides whose rows those are.
 *
 *  Two limits belong here because this is the only door in:
 *   - Paging, 1,000 rows a page, so a big account is read whole.
 *   - A ceiling on what one turn may load — 4 MB of row data. Past it the turn
 *     stops with a plain sentence instead of reading an account into a function
 *     until it dies. Nothing is written.
 *
 *  Missing rows are filled with empties, never with the stores' example seeds:
 *  the seeds are device scaffolding, not a person's data, and a strict scope
 *  (storage.ts) is set once the rows are in so a store nobody filled throws
 *  instead of inventing rows. */

/** The ceiling on one turn's loaded rows. */
export const MAX_ROW_BYTES = 4 * 1024 * 1024;

/** Thrown when the caller's rows pass the ceiling above. */
export class RowsTooBigError extends Error {
  constructor(public readonly bytes: number) {
    super('The account’s items are larger than one turn can load');
    this.name = 'RowsTooBigError';
  }
}

export interface ToolKind {
  /** The `items.kind`. */
  kind: string;
  /** The store key the browser keeps this kind under (src/*.ts). */
  key: string;
  /** One row holds the whole state (the Library shelf), not one item a row. */
  single?: boolean;
  /** What a scope gets when the account has no row yet. */
  empty?: () => unknown;
}

/** Every kind the tools read or write. A kind the browser syncs and this table
 *  does not name would read as empty on a server turn, so checks/server.mjs
 *  holds it against the stores the registry imports. */
export const TOOL_KINDS: ToolKind[] = [
  { kind: 'task', key: 'eumae:tasks' },
  { kind: 'taskList', key: 'eumae:taskLists' },
  { kind: 'event', key: 'eumae:events' },
  { kind: 'goal', key: 'eumae:goals' },
  { kind: 'project', key: 'eumae:projects' },
  { kind: 'note', key: 'eumae:notes' },
  { kind: 'thread', key: 'eumae:threads' },
  { kind: 'library', key: 'eumae:library', single: true, empty: emptyLibState },
];

/** What Eumae's CURRENT STATE block counts (S5): these five only. */
export const STATE_KINDS: ToolKind[] = TOOL_KINDS.filter((k) => ['task', 'event', 'goal', 'project', 'note'].includes(k.kind));

export interface Row {
  kind: string;
  id: string;
  data: unknown;
}

/** The caller's live rows for these kinds, paged, under the ceiling. Runs with
 *  the caller's own token, so row-level security is what limits it to them. */
export async function loadRows(token: string, callerId: string, kinds: ToolKind[] = TOOL_KINDS): Promise<Row[]> {
  const db = callerClient(token);
  const rows: Row[] = [];
  let bytes = 0;
  const PAGE = 1000;
  for (const def of kinds) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from('items')
        .select('id,data')
        .eq('user_id', callerId)
        .eq('kind', def.kind)
        .is('deleted_at', null)
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      const got = data ?? [];
      for (const r of got) {
        const data = (r as { data: unknown }).data;
        bytes += Buffer.byteLength(JSON.stringify(data) ?? '');
        if (bytes > MAX_ROW_BYTES) throw new RowsTooBigError(bytes);
        rows.push({ kind: def.kind, id: String((r as { id: unknown }).id), data });
      }
      if (got.length < PAGE) break;
    }
  }
  return rows;
}

/** Lays the rows into this request's scope under the keys the stores use. A
 *  kind with no rows is given its empty value — never a seed. */
export function fillScope(rows: Row[], kinds: ToolKind[] = TOOL_KINDS): void {
  const scope = currentScope();
  for (const def of kinds) {
    const mine = rows.filter((r) => r.kind === def.kind);
    if (def.single) {
      scope.kv.set(def.key, JSON.stringify(mine[0] ? mine[0].data : def.empty ? def.empty() : {}));
    } else {
      scope.kv.set(def.key, JSON.stringify(mine.map((r) => r.data)));
    }
  }
}


export interface ChangedRow {
  kind: string;
  id: string;
  /** What the row holds now; null when the plan removed it. */
  data: unknown | null;
  /** What it held before the plan; null when the plan created it. */
  before: unknown | null;
}

/** The scope's stored values for these kinds, as they stand before a plan runs. */
export function snapshotScope(kinds: ToolKind[] = TOOL_KINDS): Map<string, string> {
  const scope = currentScope();
  const out = new Map<string, string>();
  for (const def of kinds) out.set(def.kind, scope.kv.get(def.key) ?? '');
  return out;
}

/** What changed in the scope since `before`: one entry per created, edited or
 *  removed row, with the row before it too (that is the plan's Undo). */
export function diffScope(before: Map<string, string>, kinds: ToolKind[] = TOOL_KINDS): ChangedRow[] {
  const scope = currentScope();
  const out: ChangedRow[] = [];
  for (const def of kinds) {
    const was = before.get(def.kind) ?? '';
    const now = scope.kv.get(def.key) ?? '';
    if (was === now) continue;
    if (def.single) {
      const prev: unknown = was ? JSON.parse(was) : null;
      const next: unknown = now ? JSON.parse(now) : null;
      if (JSON.stringify(prev) !== JSON.stringify(next)) out.push({ kind: def.kind, id: 'state', data: next, before: prev });
      continue;
    }
    const prevList = (was ? JSON.parse(was) : []) as Record<string, unknown>[];
    const nextList = (now ? JSON.parse(now) : []) as Record<string, unknown>[];
    const prevById = new Map(prevList.map((i) => [String(i.id), i]));
    const nextById = new Map(nextList.map((i) => [String(i.id), i]));
    for (const [id, item] of nextById) {
      const p = prevById.get(id);
      if (!p || JSON.stringify(p) !== JSON.stringify(item)) out.push({ kind: def.kind, id, data: item, before: p ?? null });
    }
    for (const [id, item] of prevById) if (!nextById.has(id)) out.push({ kind: def.kind, id, data: null, before: item });
  }
  return out;
}

/** Writes changed rows to `items` as the caller: changed and new rows as they
 *  stand now, removed ones soft-deleted (`deleted_at`, data kept for Undo). */
export async function writeRows(token: string, callerId: string, rows: ChangedRow[]): Promise<void> {
  if (!rows.length) return;
  const now = new Date().toISOString();
  const ups = rows.map((r) => ({
    user_id: callerId,
    kind: r.kind,
    id: r.id,
    data: (r.data === null ? r.before : r.data) as never,
    updated_at: now,
    deleted_at: r.data === null ? now : null,
  }));
  const { error } = await callerClient(token).from('items').upsert(ups, { onConflict: 'user_id,kind,id' });
  if (error) throw new Error(error.message);
}

/** Put rows back the way they were before a plan ran (Undo): a row that
 *  existed is written back as it was; a row the plan created is soft-deleted.
 *  `rows` is the plan's own `before` list. Returns what the browser should
 *  apply to its stores. */
export async function restoreRows(token: string, callerId: string, rows: ChangedRow[]): Promise<ChangedRow[]> {
  const now = new Date().toISOString();
  const ups = rows.map((r) => ({
    user_id: callerId,
    kind: r.kind,
    id: r.id,
    data: (r.before === null ? r.data : r.before) as never,
    updated_at: now,
    deleted_at: r.before === null ? now : null,
  }));
  if (ups.length) {
    const { error } = await callerClient(token).from('items').upsert(ups, { onConflict: 'user_id,kind,id' });
    if (error) throw new Error(error.message);
  }
  return rows.map((r) => ({ kind: r.kind, id: r.id, data: r.before ?? r.data, before: r.before === null ? r.data : r.before }));
}
