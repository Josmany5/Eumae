import type { ApiChatBody, ThreadTurn } from './request.js';
import type { Plan } from './eumae/plan.js';
import type { EumaeStep } from './eumae/plan.js';
import { createStore, currentScope, ROOT } from './storage.js';

/** One message in a thread. Attachments are pointers (§4.15): `uploadId`
 *  survives in storage, `url` is memory-only (live send + live preview). */
export interface Msg extends ThreadTurn {
  id: number;
  body?: ApiChatBody;
  streaming?: boolean;
  note?: string;
  /** The server's machine-readable reason for a refused reply — today only
   *  'usage_exhausted', which the bubble draws as the out-of-usage card with
   *  its two doors. Kept on the message so the card survives a reload. */
  code?: string;
  sources?: { uri: string; title: string }[];
  attachments?: { label: string; icon: string; uploadId?: string; url?: string }[];
  ts: number;
  /** Eumae's staged changes for this reply, shown as a plan card. */
  plan?: Plan;
  /** Eumae's tool steps for this reply ("Read the overview"). */
  steps?: EumaeStep[];
  /** A page this reply made or changed in the Sandbox (src/sandbox.ts). */
  made?: { id: string; v: number; title: string };
}

/** A conversation thread — the unit of chat persistence. */
export interface Thread {
  id: string;
  /** First user message, truncated. Generated on first send. */
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Msg[];
  /** Where it started, when not in Chat ("Console office"). */
  from?: string;
}

const CURRENT_KEY = 'eumae:currentThread';

const store = createStore<Thread[]>('eumae:threads', {
  seed: () => [],
  normalize: (parsed) => (Array.isArray(parsed) ? cleanThreads(parsed) : []),
  persistNormalized: true,
});

function load(): Thread[] {
  return store.read();
}

/* A bad row dies once: the cleaned list is written back (persistNormalized),
   so the next boot never reads it again. A crash-looping message is dropped
   here, before React ever sees it. */
function cleanThreads(parsed: unknown[]): Thread[] {
  const cleaned: Thread[] = [];
  for (const t of parsed) {
    if (!isThread(t)) continue;
    const msgs = cleanMessages(t.messages);
    /* Blank chats saved before drafts existed: drop them. */
    if (!msgs.length) continue;
    /* Office threads are labelled by page alone ("Console"), not "Console office". */
    const from = t.from;
    const fix = !!from && from.endsWith(' office');
    cleaned.push(fix ? { ...t, title: t.title === from ? from!.slice(0, -7) : t.title, from: from!.slice(0, -7), messages: msgs } : { ...t, messages: msgs });
  }
  return cleaned;
}

/* Something outside Chat (Eumae's office) changed a thread: App re-reads. */
export const THREADS_EVENT = 'eumae:threads';
export function threadsChanged(): void {
  try {
    window.dispatchEvent(new Event(THREADS_EVENT));
  } catch {
    /* no window in checks */
  }
}

function save(threads: Thread[]): void {
  store.write(threads);
}

export function getThreads(): Thread[] {
  return [...load()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/* A new chat is a draft held in memory until its first message (his call,
   Oct 19): opening the app or tapping New chat no longer saves a blank
   "New chat" into history. */
const drafts = new Map<string, Thread>();

export function getThread(id: string): Thread | undefined {
  return load().find((t) => t.id === id) ?? drafts.get(id);
}

export function saveThread(thread: Thread): void {
  if (drafts.has(thread.id)) {
    if (!thread.messages.length) {
      drafts.set(thread.id, { ...thread, updatedAt: Date.now() });
      return;
    }
    drafts.delete(thread.id);
  }
  const threads = load();
  const i = threads.findIndex((t) => t.id === thread.id);
  const updated = { ...thread, updatedAt: Date.now() };
  if (i >= 0) threads[i] = updated;
  else threads.push(updated);
  save(threads);
}

export function createThread(): Thread {
  const now = Date.now();
  const thread: Thread = {
    /* Random suffix: two creates in the same millisecond (fast double-tap New
       chat, StrictMode double-boot) must never mint the same id and overwrite
       each other. Same shape as uploads.ts. */
    id: `t${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    title: 'New chat',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  drafts.set(thread.id, thread);
  return thread;
}

/* A chat as a Markdown file, downloaded. Shared by the phone drawer and the
   desktop rail so both export the same thing. */
export function downloadThread(id: string): void {
  const thread = getThread(id);
  if (!thread) return;
  const lines = [`# ${thread.title}`, ''];
  lines.push(`_${new Date(thread.createdAt).toLocaleString()}_`, '');
  for (const m of thread.messages) {
    const who = m.role === 'you' ? '**You**' : '**Eumae**';
    const time = m.ts ? ` <sub>${new Date(m.ts).toLocaleTimeString()}</sub>` : '';
    lines.push(`${who}${time}`, '', m.text || '', '');
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${thread.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

export function deleteThread(id: string): void {
  save(load().filter((t) => t.id !== id));
}

/* S6: the chat Eumae is answering in never gets deleted from under her
   (registry's busyChat). On the device that is the open chat plus any chat an
   office tab has open (keys eumae:office:<tab>, Office.tsx). A server request
   has no device: the turn marks the chat it answers in through the request's
   own scope, so the answer lives with the request and never at module level. */
const BUSY_KEY = 'eumae:busyChat';

/** Server turns only: the chat this request is answering in. */
export function markBusyChat(id: string | null): void {
  const scope = currentScope();
  if (scope === ROOT) return;
  if (id) scope.kv.set(BUSY_KEY, id);
  else scope.kv.delete(BUSY_KEY);
}

/** The chats that must not be deleted right now (the open chat, office tabs). */
export function busyChatIds(): string[] {
  const scope = currentScope();
  if (scope !== ROOT) {
    const id = scope.kv.get(BUSY_KEY);
    return id ? [id] : [];
  }
  const out: string[] = [];
  try {
    const cur = localStorage.getItem(CURRENT_KEY);
    if (cur) out.push(cur);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('eumae:office:')) {
        const v = localStorage.getItem(k);
        if (v) out.push(v);
      }
    }
  } catch {
    /* storage blocked */
  }
  return out;
}

export function getCurrentThreadId(): string | null {
  const scope = currentScope();
  if (scope !== ROOT) return scope.kv.get(BUSY_KEY) ?? null;
  try {
    return localStorage.getItem(CURRENT_KEY);
  } catch {
    return null;
  }
}

export function setCurrentThreadId(id: string): void {
  try {
    localStorage.setItem(CURRENT_KEY, id);
  } catch {
    /* Non-fatal. */
  }
}

/** Title from the first user message — whole words, no newlines. Cutting
 *  mid-word used to leave titles like "Plan my da…". */
export function titleFor(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New chat';
  if (clean.length <= 40) return clean;
  const cut = clean.slice(0, 40);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 12 ? cut.slice(0, lastSpace) : cut) + '…';
}

/** A stored thread is only usable if it has the shape we expect. Threads are
 *  checked on load, and now their messages are too: one malformed message
 *  (wrong types, unknown role, bad attachment/source rows) used to reach
 *  React and crash the whole boot — Reload re-read the same row and crashed
 *  again, with no way out but clearing site data by hand. Bad rows are
 *  dropped here, before React ever sees them; `load()` writes the cleaned
 *  list back so a bad row dies once. */
function isThread(t: unknown): t is Thread {
  if (!t || typeof t !== 'object') return false;
  const o = t as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.title === 'string' &&
    typeof o.createdAt === 'number' &&
    typeof o.updatedAt === 'number' &&
    Array.isArray(o.messages)
  );
}

/** One stored message is usable if its core fields hold. Unknown extra keys
 *  are fine (forward-compatible); wrong-typed core or sub-rows are not. */
function isMsg(m: unknown): m is Msg {
  if (!m || typeof m !== 'object') return false;
  const o = m as Record<string, unknown>;
  if (typeof o.id !== 'number' || !Number.isFinite(o.id)) return false;
  if (o.role !== 'you' && o.role !== 'eumae') return false;
  if (typeof o.text !== 'string') return false;
  if (typeof o.ts !== 'number' || !Number.isFinite(o.ts)) return false;
  if (o.streaming !== undefined && typeof o.streaming !== 'boolean') return false;
  if (o.note !== undefined && typeof o.note !== 'string') return false;
  if (o.code !== undefined && typeof o.code !== 'string') return false;
  if (o.sources !== undefined) {
    if (!Array.isArray(o.sources)) return false;
    for (const s of o.sources) {
      if (!s || typeof s !== 'object') return false;
      const so = s as Record<string, unknown>;
      if (typeof so.uri !== 'string' || typeof so.title !== 'string') return false;
    }
  }
  if (o.attachments !== undefined) {
    if (!Array.isArray(o.attachments)) return false;
    for (const a of o.attachments) {
      if (!a || typeof a !== 'object') return false;
      const ao = a as Record<string, unknown>;
      if (typeof ao.label !== 'string' || typeof ao.icon !== 'string') return false;
      if (ao.uploadId !== undefined && typeof ao.uploadId !== 'string') return false;
      if (ao.url !== undefined && typeof ao.url !== 'string') return false;
    }
  }
  return true;
}

function cleanMessages(messages: unknown): Msg[] {
  if (!Array.isArray(messages)) return [];
  return messages.filter(isMsg).map(cleanEumae);
}

/* A plan or steps that don't parse are dropped from the message rather than
   dropping the message. A plan left "running" by a reload mid-run can't be
   trusted either way, so it reads as failed. */
function cleanEumae(m: Msg): Msg {
  const o = m as Msg & { plan?: unknown; steps?: unknown };
  let out: Msg = m;
  if (o.plan !== undefined) {
    const p = o.plan as Partial<Plan> | null;
    const ok = !!p && typeof p === 'object' && typeof p.id === 'string' && Array.isArray(p.steps) && typeof p.status === 'string';
    if (!ok) {
      const { plan: _p, ...rest } = out;
      void _p;
      out = rest;
    } else if (p!.status === 'running') out = { ...out, plan: { ...(p as Plan), status: 'failed', error: 'Interrupted. Check your items before trying again.' } };
  }
  if (o.steps !== undefined && !(Array.isArray(o.steps) && o.steps.every((x) => x && typeof (x as EumaeStep).label === 'string'))) {
    const { steps: _s, ...rest } = out;
    void _s;
    out = rest;
  }
  return out;
}

/* Undo: a deep copy of the store taken before a delete; the toast's Undo
   writes it back. Same shape as snapshotTasks / snapshotLibrary. */
export function snapshotThreads(): Thread[] {
  return JSON.parse(JSON.stringify(load()));
}

export function restoreThreads(s: Thread[]): void {
  save(s);
}
