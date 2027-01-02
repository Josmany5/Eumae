import type { SupabaseClient } from '@supabase/supabase-js';
import { onStoreWrite } from './storage';
import { accessToken, dataClient } from './auth';
import { getTasks, getLists, restoreTasks } from './tasks';
import { getNotes, restoreNotes } from './notes';
import { getEvents, restoreEvents } from './events';
import { getGoals, restoreGoals } from './goals';
import { getProjects, getPinnedProjectId, restoreProjects } from './projects';
import { getRoles, restoreRoles } from './roles';
import { getFlows, restoreFlows } from './flows';
import { getThreads, restoreThreads } from './threads';
import { snapshotSbx, restoreSbx } from './sandbox';
import { getLibFilesRaw, restoreLibFiles, snapshotLibSettings, restoreLibSettings } from './library';
import { snapshotDash, restoreDash } from './dash';
import { listUploads } from './uploads';

/* Sync: the local stores stay the working copy (the app boots and runs from
 * the device, signed in or not); this module carries them to the `items`
 * table and back. A store write marks its kind dirty; a flush merges that
 * kind against the server three ways — what this device last synced (the
 * base) is the referee, so a change made on one side only always wins, and
 * a change made on both sides goes to the newer stamp inside the item.
 *
 * Not synced, on purpose: uploads (their bytes live in this device's
 * IndexedDB — an index row without its file would arrive broken), the
 * project pin and current thread (per-device), and device preferences
 * (theme, home toggles). Rows of retired kinds (studioChat, guild, gdash,
 * classroom: rooms removed Dec 26) stay in the table and are left alone. */

interface KindDef {
  kind: string;
  single: boolean;
  read: () => unknown[];
  restore: (items: unknown[]) => void;
  idOf: (item: unknown) => string;
}

const byId = (item: unknown): string => String((item as { id: unknown }).id);
const stateId = (): string => 'state';
const single = (readOne: () => unknown, restoreOne: (value: unknown) => void): Pick<KindDef, 'read' | 'restore'> => ({
  read: () => [readOne()],
  restore: (items) => {
    if (items.length) restoreOne(items[0]);
  },
});

const KINDS: (KindDef & { key: string })[] = [
  { key: 'eumae:tasks', kind: 'task', single: false, read: () => getTasks(), restore: (v) => restoreTasks({ tasks: v as never[], lists: getLists() }), idOf: byId },
  { key: 'eumae:taskLists', kind: 'taskList', single: false, read: () => getLists(), restore: (v) => restoreTasks({ tasks: getTasks(), lists: v as never[] }), idOf: byId },
  { key: 'eumae:notes', kind: 'note', single: false, read: () => getNotes(), restore: (v) => restoreNotes(v as never[]), idOf: byId },
  { key: 'eumae:events', kind: 'event', single: false, read: () => getEvents(), restore: (v) => restoreEvents(v as never[]), idOf: byId },
  { key: 'eumae:goals', kind: 'goal', single: false, read: () => getGoals(), restore: (v) => restoreGoals(v as never[]), idOf: byId },
  { key: 'eumae:projects', kind: 'project', single: false, read: () => getProjects(), restore: (v) => restoreProjects({ projects: v as never[], pin: getPinnedProjectId() }), idOf: byId },
  { key: 'eumae:roles', kind: 'role', single: false, read: () => getRoles(), restore: (v) => restoreRoles(v as never[]), idOf: (r) => String((r as { n: unknown }).n) },
  { key: 'eumae:flows', kind: 'flow', single: false, read: () => getFlows(), restore: (v) => restoreFlows(v as never[]), idOf: byId },
  { key: 'eumae:threads', kind: 'thread', single: false, read: () => getThreads(), restore: (v) => restoreThreads(v as never[]), idOf: byId },
  { key: 'eumae:sandbox', kind: 'sandbox', single: false, read: () => snapshotSbx(), restore: (v) => restoreSbx(v as never[]), idOf: byId },
  /* The Library shelf is two kinds over one store: each file is its own row,
     and one 'library' row keeps the shelf's settings (Dec 26). */
  { key: 'eumae:library', kind: 'file', single: false, read: () => getLibFilesRaw(), restore: (v) => restoreLibFiles(v), idOf: byId },
  { key: 'eumae:library', kind: 'library', single: true, idOf: stateId, ...single(() => snapshotLibSettings(), (v) => restoreLibSettings(v)) },
  { key: 'eumae:dash', kind: 'dash', single: true, idOf: stateId, ...single(() => snapshotDash(), (v) => restoreDash(v as never)) },
];
/* A store key can feed more than one kind (the Library shelf does). */
const BY_KEY: Record<string, (typeof KINDS)[number][]> = {};
for (const d of KINDS) (BY_KEY[d.key] ??= []).push(d);
const BY_KIND: Record<string, (typeof KINDS)[number]> = Object.fromEntries(KINDS.map((d) => [d.kind, d]));

/* The item's own clock, when it carries one. Stamps settle only the
 * both-sides-changed case; one-sided changes never reach the comparison. */
function stampOf(item: unknown): number {
  if (!item || typeof item !== 'object') return 0;
  const o = item as Record<string, unknown>;
  for (const k of ['updatedAt', 'upd', 'createdAt']) {
    if (typeof o[k] === 'number') return o[k] as number;
  }
  return 0;
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
const hashOf = (item: unknown): string => hash(JSON.stringify(item));

export interface RemoteItem {
  data: unknown;
  deleted: boolean;
}
export interface BaseEntry {
  h: string;
  t: number;
}
export interface MergeOut {
  local: unknown[];
  localChanged: boolean;
  upserts: { id: string; data: unknown }[];
  deletes: { id: string; data: unknown }[];
  base: Record<string, BaseEntry>;
}

/* The merge, pure so checks/sync.mjs can run every case. `base` is what this
 * device last agreed with the server; an id missing from `remote` while
 * present in `base` is left alone — rows are never hard-deleted here, so an
 * absence means the read was partial, not that the item is gone. */
export function mergeKind(
  def: { single: boolean; idOf: (item: unknown) => string },
  localItems: unknown[],
  remote: Map<string, RemoteItem>,
  base: Record<string, BaseEntry>,
): MergeOut {
  const localById = new Map<string, unknown>();
  for (const item of localItems) localById.set(def.idOf(item), item);
  const firstSync = Object.keys(base).length === 0;
  const remoteAlive = [...remote.values()].some((r) => !r.deleted);

  const out: MergeOut = { local: [], localChanged: false, upserts: [], deletes: [], base: {} };
  const keepLocal = (id: string, item: unknown) => {
    out.local.push(item);
    out.base[id] = { h: hashOf(item), t: stampOf(item) };
  };
  const takeRemote = (id: string, item: unknown) => {
    out.local.push(item);
    out.base[id] = { h: hashOf(item), t: stampOf(item) };
  };

  const ids = new Set<string>([...localById.keys(), ...remote.keys(), ...Object.keys(base)]);
  for (const id of ids) {
    const l = localById.get(id);
    const r = remote.get(id);
    const b = base[id];
    /* First contact with an account that already has this kind: the
     * untouched example rows on this device were scaffolding, not data. */
    if (
      firstSync &&
      !def.single &&
      remoteAlive &&
      l !== undefined &&
      r === undefined &&
      b === undefined &&
      (l as { example?: unknown }).example === true
    ) {
      continue;
    }
    if (l !== undefined && r === undefined) {
      if (b === undefined) {
        keepLocal(id, l);
        out.upserts.push({ id, data: l });
      } else {
        keepLocal(id, l);
      }
      continue;
    }
    if (l === undefined && r !== undefined) {
      if (r.deleted) continue;
      if (b === undefined) {
        takeRemote(id, r.data);
        continue;
      }
      /* Deleted here. A remote that also changed wins — the delete was made
       * without seeing that change; an unchanged remote lets it stand. */
      if (hashOf(r.data) !== b.h) takeRemote(id, r.data);
      else out.deletes.push({ id, data: r.data });
      continue;
    }
    if (l === undefined && r === undefined) continue;
    /* A single's local value on a never-synced device is a seed or a
     * pre-account edit; the account's state wins, or every fresh device
     * would overwrite it with its own seed. */
    if (firstSync && def.single && l !== undefined && r !== undefined && !r.deleted) {
      takeRemote(id, r.data);
      continue;
    }
    if (l !== undefined && r !== undefined) {
      if (r.deleted) {
        if (def.single || b === undefined || hashOf(l) === b.h) continue;
        keepLocal(id, l);
        out.upserts.push({ id, data: l });
        continue;
      }
      const localChanged = b === undefined || hashOf(l) !== b.h;
      const remoteChanged = b === undefined || hashOf(r.data) !== b.h;
      if (!localChanged && !remoteChanged) {
        keepLocal(id, l);
      } else if (localChanged && !remoteChanged) {
        keepLocal(id, l);
        out.upserts.push({ id, data: l });
      } else if (!localChanged && remoteChanged) {
        takeRemote(id, r.data);
      } else if (stampOf(r.data) >= stampOf(l)) {
        /* Both sides changed, and the server's row is as new as this device's
           (or newer). The tie goes to the server on purpose (S7): a plan
           approved on the server writes its rows there, and most rows carry no
           edit stamp of their own (a task's `createdAt` never moves). With the
           old strict `>` the browser's stale copy won a tie and overwrote what
           the server had just written — the browser could undo an approval.
           A device edit made later than the server's row still wins. */
        takeRemote(id, r.data);
      } else {
        keepLocal(id, l);
        out.upserts.push({ id, data: l });
      }
      continue;
    }
  }

  const before = localItems.map((i) => hashOf(i)).join('|');
  const after = out.local.map((i) => hashOf(i)).join('|');
  out.localChanged = before !== after;
  return out;
}

/* ── Status, for the Settings surface ─────────────────────────────── */

export type SyncStatus = 'off' | 'syncing' | 'idle' | 'error';
let statusSnap: { status: SyncStatus; lastAt: number } = { status: 'off', lastAt: 0 };
const statusListeners = new Set<() => void>();
export function syncStatus(): { status: SyncStatus; lastAt: number } {
  return statusSnap;
}
export function onSyncStatus(fn: () => void): () => void {
  statusListeners.add(fn);
  return () => {
    statusListeners.delete(fn);
  };
}
function setStatus(next: SyncStatus): void {
  statusSnap = { status: next, lastAt: next === 'idle' ? Date.now() : statusSnap.lastAt };
  statusListeners.forEach((fn) => fn());
}

/* ── The engine ───────────────────────────────────────────────────── */

const BASE_KEY = 'eumae:syncBase';
type AllBase = Record<string, Record<string, Record<string, BaseEntry>>>;

function loadAllBase(): AllBase {
  try {
    const raw = localStorage.getItem(BASE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as AllBase) : {};
  } catch {
    return {};
  }
}
function saveAllBase(all: AllBase): void {
  try {
    localStorage.setItem(BASE_KEY, JSON.stringify(all));
  } catch {
    /* Storage full — the next boot re-merges from the server instead. */
  }
}

let started = false;
let stopped = false;
/* Bumped by stopSync: an in-flight pass that wakes up after the bump sees it
 * is stale and writes nothing — not a restore, not a base, not a row — so a
 * slow save can never land on a device that was just wiped. */
let epoch = 0;
let client: SupabaseClient | null = null;
let userId: string | null = null;
let applying = false;
let lastMemFailed = false;
const dirty = new Set<string>();
/* What each store held before sync touched it: the seeds this device shipped
 * with. `unsyncedCounts` uses it to tell the person's rows from the
 * scaffolding on a device that has never synced. */
const seedHashes = new Map<string, Set<string>>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> | null = null;

/* ── Erase (his rule, Jan 1) ────────────────────────────────────────────
 * A deleted chat or memory is gone for real once its Undo has passed:
 * /api/erase wipes the caller's leftovers (retired memories, the text and
 * history copies of deleted chats, their turn logs). Asked for a while after
 * any chat change, and once at start for anything older. */
let eraseTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleErase(delay: number): void {
  if (eraseTimer) clearTimeout(eraseTimer);
  eraseTimer = setTimeout(() => {
    eraseTimer = null;
    void (async () => {
      const token = await accessToken().catch(() => null);
      if (!token || stopped) return;
      await fetch('/api/erase', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    })();
  }, delay);
}

export async function startSync(): Promise<void> {
  if (started) return;
  started = true;
  for (const def of KINDS) seedHashes.set(def.kind, new Set(def.read().map(hashOf)));
  onStoreWrite((key) => {
    /* A chat deleted here is erased for real after its Undo (20 s covers the
       8 s Undo and the server's 15 s grace). */
    if (key === 'eumae:threads') scheduleErase(20_000);
    const defs = BY_KEY[key];
    if (defs && !applying && !stopped) {
      for (const def of defs) dirty.add(def.kind);
      scheduleFlush();
    }
  });
  if (typeof window !== 'undefined') window.addEventListener('online', scheduleFlush);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void syncMemories(epoch).catch(() => setStatus('error'));
    });
  }
  await accessToken();
  const c = await dataClient();
  if (!c) {
    setStatus('off');
    return;
  }
  client = c;
  const { data } = await c.auth.getSession();
  if (!data.session) {
    setStatus('off');
    return;
  }
  userId = data.session.user.id;
  scheduleErase(3_000);
  for (const def of KINDS) dirty.add(def.kind);
  c.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      /* The session ended — signed out here, or in another open tab. Save
         nothing more and go back to the sign-in screen: stopSync bumps the
         epoch first, so a pass already in flight wakes up stale and writes
         nothing back. */
      userId = null;
      stopSync();
      if (typeof location !== 'undefined') location.reload();
      return;
    }
    if (session.user.id !== userId) {
      userId = session.user.id;
      for (const def of KINDS) dirty.add(def.kind);
      scheduleFlush();
    }
  });
  await flush();
}

function scheduleFlush(): void {
  if (flushTimer) clearTimeout(flushTimer);
  if (stopped) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, 600);
}

async function flush(): Promise<void> {
  if (flushing) return flushing;
  if (stopped || !client || !userId || dirty.size === 0) return;
  const myEpoch = epoch;
  const kinds = [...dirty];
  dirty.clear();
  setStatus('syncing');
  flushing = (async () => {
    const failed: string[] = [];
    for (const kind of kinds) {
      if (myEpoch !== epoch) return;
      try {
        await syncKind(BY_KIND[kind], myEpoch);
      } catch {
        failed.push(kind);
      }
    }
    let memFailed = false;
    if (myEpoch === epoch) {
      try {
        await syncMemories(myEpoch);
      } catch {
        memFailed = true;
      }
    }
    lastMemFailed = memFailed;
    if (myEpoch !== epoch) return;
    for (const kind of failed) dirty.add(kind);
    setStatus(failed.length || memFailed ? 'error' : 'idle');
  })();
  try {
    await flushing;
  } finally {
    flushing = null;
  }
  if (dirty.size) scheduleFlush();
}

async function pullKind(kind: string): Promise<Map<string, RemoteItem>> {
  const rows = new Map<string, RemoteItem>();
  if (!client || !userId) return rows;
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('items')
      .select('id,data,deleted_at')
      .eq('user_id', userId)
      .eq('kind', kind)
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) rows.set(String(row.id), { data: row.data, deleted: row.deleted_at != null });
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

async function syncKind(def: (typeof KINDS)[number], myEpoch: number): Promise<void> {
  if (!client || !userId) return;
  const all = loadAllBase();
  const mine = all[userId] ?? {};
  const base = mine[def.kind] ?? {};
  const remote = await pullKind(def.kind);
  if (myEpoch !== epoch) return;
  const merged = mergeKind(def, def.read(), remote, base);

  if (merged.localChanged) {
    applying = true;
    try {
      def.restore(merged.local);
    } finally {
      applying = false;
    }
  }
  const now = new Date().toISOString();
  if (merged.upserts.length) {
    const rows = merged.upserts.map((u) => ({
      user_id: userId as string,
      kind: def.kind,
      id: u.id,
      data: u.data as never,
      updated_at: now,
      deleted_at: null,
    }));
    const { error } = await client.from('items').upsert(rows, { onConflict: 'user_id,kind,id' });
    if (error) throw new Error(error.message);
    if (myEpoch !== epoch) return;
  }
  if (merged.deletes.length) {
    const rows = merged.deletes.map((d) => ({
      user_id: userId as string,
      kind: def.kind,
      id: d.id,
      data: d.data as never,
      updated_at: now,
      deleted_at: now,
    }));
    const { error } = await client.from('items').upsert(rows, { onConflict: 'user_id,kind,id' });
    if (error) throw new Error(error.message);
    if (myEpoch !== epoch) return;
  }
  if (myEpoch !== epoch) return;
  mine[def.kind] = merged.base;
  all[userId] = mine;
  saveAllBase(all);
}

/* ── Saved memories → the memories table ────────────────────────────
 * Settings keeps what Eumae was taught in `eumae:mems` ({id, t}) through
 * its own hook, not a store module, so there is no write to hook into:
 * this reconciles the whole list on every flush and whenever the app
 * comes back to the front. The base remembers which server row each
 * local memory is, so an edit replaces the old row and a forget deletes
 * its row outright — no copy is kept (his rule, Jan 1). */

const MEMS_KEY = 'eumae:mems';
const MEM_BASE_KEY = 'eumae:syncMemBase';

interface Mem {
  id: string;
  t: string;
}
interface MemBaseEntry {
  uuid: string;
  h: string;
}
type AllMemBase = Record<string, Record<string, MemBaseEntry>>;

function readMems(): Mem[] {
  try {
    const raw = localStorage.getItem(MEMS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((m): m is Mem => !!m && typeof m === 'object' && typeof (m as Mem).id === 'string' && typeof (m as Mem).t === 'string')
      : [];
  } catch {
    return [];
  }
}
function writeMems(mems: Mem[]): void {
  try {
    localStorage.setItem(MEMS_KEY, JSON.stringify(mems));
  } catch {
    /* Non-fatal — the reconcile runs again on the next flush. */
  }
}
function loadMemBase(): AllMemBase {
  try {
    const raw = localStorage.getItem(MEM_BASE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as AllMemBase) : {};
  } catch {
    return {};
  }
}
function saveMemBase(all: AllMemBase): void {
  try {
    localStorage.setItem(MEM_BASE_KEY, JSON.stringify(all));
  } catch {
    /* Non-fatal. */
  }
}

let memBusy = false;
/** A change arrived while a pass was running: run once more after it. */
let memAgain = false;
let memTimer: ReturnType<typeof setTimeout> | null = null;

/** Settings calls this when a memory is added, edited or forgotten (Jan 1 bug:
 *  a forgotten memory stayed live on the server, and so in Eumae's prompt,
 *  until some other item happened to sync or the app came back to the front).
 *  The memories list is not a store kind, so no store write ever woke a flush
 *  for it. Now the change itself does, within a second. */
export function memoriesChanged(): void {
  if (memTimer) clearTimeout(memTimer);
  memTimer = setTimeout(() => {
    memTimer = null;
    if (stopped) return;
    void syncMemories(epoch).catch(() => setStatus('error'));
  }, 600);
}

async function syncMemories(myEpoch: number): Promise<void> {
  if (!client || !userId) return;
  if (memBusy) {
    memAgain = true;
    return;
  }
  memBusy = true;
  try {
    const rows: { id: string; text: string }[] = [];
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client
        .from('memories')
        .select('id,text')
        .eq('user_id', userId)
        .is('retired_at', null)
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) rows.push({ id: String(r.id), text: String(r.text) });
      if (!data || data.length < PAGE) break;
    }
    if (myEpoch !== epoch) return;
    const byUuid = new Map(rows.map((r) => [r.id, r.text]));
    const byText = new Map<string, string>();
    for (const r of rows) if (!byText.has(r.text)) byText.set(r.text, r.id);

    const all = loadMemBase();
    const base: Record<string, MemBaseEntry> = all[userId] ?? {};
    const mems = readMems();
    /* What the list looked like when this pass read it: a delete made while
       the pass runs must never be written over with the older list. */
    const readRaw = localStorage.getItem(MEMS_KEY);
    const localIds = new Set(mems.map((m) => m.id));
    const claimed = new Set<string>();
    let memsChanged = false;

    for (const m of mems) {
      if (myEpoch !== epoch) return;
      const b = base[m.id];
      if (b) {
        const serverText = byUuid.get(b.uuid);
        if (serverText === m.t) {
          claimed.add(b.uuid);
          continue;
        }
        if (serverText !== undefined && hash(m.t) === b.h) {
          m.t = serverText;
          base[m.id] = { uuid: b.uuid, h: hash(serverText) };
          claimed.add(b.uuid);
          memsChanged = true;
          continue;
        }
        if (serverText !== undefined) {
          const { error } = await client.from('memories').delete().eq('id', b.uuid);
          if (error) throw new Error(error.message);
          claimed.add(b.uuid);
        }
        delete base[m.id];
      }
      const existing = byText.get(m.t);
      if (existing && !claimed.has(existing)) {
        base[m.id] = { uuid: existing, h: hash(m.t) };
        claimed.add(existing);
      } else {
        const { data, error } = await client
          .from('memories')
          .insert({ user_id: userId, text: m.t, source: 'settings' })
          .select('id')
          .single();
        if (error) throw new Error(error.message);
        const uuid = String((data as { id: unknown }).id);
        base[m.id] = { uuid, h: hash(m.t) };
        claimed.add(uuid);
        byText.set(m.t, uuid);
      }
    }
    /* Texts forgotten in this pass. A second server row with the same words
       (a duplicate left by an older sync) used to be pulled back in below as
       if it were new, so the memory came back after every delete (Jan 1). */
    const forgotten = new Set<string>();
    for (const [localId, b] of Object.entries(base)) {
      if (myEpoch !== epoch) return;
      if (!localIds.has(localId)) {
        const text = byUuid.get(b.uuid);
        if (text !== undefined) forgotten.add(text);
        if (byUuid.has(b.uuid)) {
          const { error } = await client.from('memories').delete().eq('id', b.uuid);
          if (error) throw new Error(error.message);
        }
        delete base[localId];
      }
    }
    for (const r of rows) {
      if (claimed.has(r.id)) continue;
      /* A duplicate of a memory kept here, or of one just forgotten: delete it. */
      if (forgotten.has(r.text) || mems.some((m) => m.t === r.text)) {
        const { error } = await client.from('memories').delete().eq('id', r.id);
        if (error) throw new Error(error.message);
        continue;
      }
      {
        const id = `m${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
        mems.push({ id, t: r.text });
        base[id] = { uuid: r.id, h: hash(r.text) };
        memsChanged = true;
      }
    }
    if (myEpoch !== epoch) return;
    if (memsChanged) {
      if (localStorage.getItem(MEMS_KEY) === readRaw) writeMems(mems);
      else memAgain = true;
    }
    all[userId] = base;
    saveMemBase(all);
  } finally {
    memBusy = false;
    if (memAgain) {
      memAgain = false;
      memoriesChanged();
    }
  }
}

/* ── Saving on demand, and counting what has not been saved ──────────
 * Sign-out (src/signout.ts) has to finish the save before it wipes, and,
 * when the save cannot finish, name exactly what is at stake. */

/** Stop the engine for good: nothing new is scheduled and a pass already in
 *  flight writes nothing more. Called when the device is about to be wiped;
 *  the page reloads right after, so there is nothing to start again. */
export function stopSync(): void {
  stopped = true;
  epoch += 1;
  dirty.clear();
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  setStatus('off');
}

/** Save everything pending now and wait for it, bounded.
 *
 *  A pass that fails leaves its kinds in `dirty`, so `ok: false` is the
 *  honest answer for "could not save". The wait is capped so a hanging
 *  request cannot keep the sign-out button spinning; on a timeout the pass
 *  goes on in the background and — if sign-out proceeds anyway — `stopSync`
 *  makes sure whatever it does next lands nowhere. */
const FLUSH_WAIT_MS = 8000;

export async function flushNow(): Promise<{ ok: boolean }> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (stopped || !client || !userId) return { ok: dirty.size === 0 && !lastMemFailed };
  const pass = (async () => {
    for (let round = 0; round < 2; round++) {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      await flush();
      if (flushing) await flushing;
      if (!dirty.size) break;
    }
  })();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const waited = await Promise.race([
    pass.then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), FLUSH_WAIT_MS);
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  return { ok: waited && dirty.size === 0 && !lastMemFailed };
}

export interface PendingCounts {
  changes: number;
  photos: number;
}

/** What the account does not have yet, counted the way the sign-out box
 *  says it: every row that differs from what this device last synced — new,
 *  edited or deleted here — memories in the same state, and every upload,
 *  because photos never sync. A device that has never synced counts only
 *  what differs from the seeds it booted with, so the warning names the
 *  person's own work and not the scaffolding. */
export function unsyncedCounts(): PendingCounts {
  /* Stopped means leaving: the device is already wiped (or being wiped), and
   * what the stores would read now is fresh seed, not the person's work. */
  if (stopped) return { changes: 0, photos: 0 };
  const all = loadAllBase();
  const mine = userId ? (all[userId] ?? {}) : {};
  let changes = 0;
  for (const def of KINDS) {
    const base = mine[def.kind] ?? {};
    const seeds = seedHashes.get(def.kind) ?? new Set<string>();
    const local = new Map<string, string>();
    for (const item of def.read()) local.set(def.idOf(item), hashOf(item));
    for (const [id, h] of local) {
      const b = base[id];
      if (b) {
        if (b.h !== h) changes += 1;
      } else if (!seeds.has(h)) {
        changes += 1;
      }
    }
    for (const id of Object.keys(base)) if (!local.has(id)) changes += 1;
  }
  const memBase = (userId ? loadMemBase()[userId] : undefined) ?? {};
  const mems = readMems();
  const memIds = new Set<string>();
  for (const m of mems) {
    memIds.add(m.id);
    const b = memBase[m.id];
    if (!b || b.h !== hash(m.t)) changes += 1;
  }
  for (const id of Object.keys(memBase)) if (!memIds.has(id)) changes += 1;
  return { changes, photos: listUploads().length };
}
