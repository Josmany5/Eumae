/* Eumae's runners: what each action in the catalog actually DOES — its run, how
 *  a write reads on the plan card (preview), and the rules a form can't express
 *  (verify: ids exist, an event has a time, end after start).
 *
 *  One entry per catalog name, paired in REGISTRY: the words the model reads
 *  live in catalog.ts (the one piece of src/ the server imports), the code that
 *  touches the stores lives here. A runner with no catalog entry — or a catalog
 *  entry with no runner — is a mistake checks/eumae.mjs names (registry-pairs).
 *
 *  The rules from the old header still hold: every create takes a list; ids
 *  must exist (verify refuses before the plan card); reads run at once; a write
 *  is only staged here and runs on Approve, atomic with the whole plan. */

import { CATALOG, GOAL_KINDS, LINKABLE } from './catalog.js';
import type { Action, Args, ItemKind, PlanLine, Result, RunCtx, StageCtx } from './catalog.js';
export type { Risk, ItemKind, PlanLine, Opened, Result, RunCtx, StageCtx, ToolMeta, Action, Args } from './catalog.js';

import { getTasks, getTask, saveTask, createTask, deleteTask, getLists, addList, type Task } from '../../src/tasks.js';
import { getEvents, getEvent, saveEvent, deleteEvent, skipOccurrence, dayEvents, ymd, importanceOf, type CalEvent } from '../../src/events.js';
import { isOverdue, toConfirm } from '../../src/due.js';
import { getGoals, saveGoal, createGoal, deleteGoal, goalPct, goalCount, isActiveGoal, goalOf, goalLinkedIds, linkToGoal, unlinkFromGoal, type Goal, type GoalLinkKind } from '../../src/goals.js';
import { getProjects, getProject, saveProject, createProject, deleteProject, linkItem, unlinkItem, projectOf, linkedIds, projectCountLabel, type LinkKind } from '../../src/projects.js';
import { getNotes, getNote, saveNote, createNote, deleteNote, titleOf, noteText } from '../../src/notes.js';
import { newMilestone, type Milestone } from '../../src/milestones.js';
import { renameList, deleteList, renameSubtask, deleteSubtask } from '../../src/tasks.js';
import { setAttendance, rescheduleOccurrence, occursOn } from '../../src/events.js';
import { setProjectDone, getPinnedProjectId, setLinkMilestone } from '../../src/projects.js';
import { getFiles, getFavs, getTrash, allFolders, getFolders, folderOf, folderPrefs, setFolderPrefs, addFile, setBody, setStatus, renameFile, saveEdit, duplicateFile, toggleFav, restoreVersion, moveFile, movableFolders, trashFile, restoreTrash, emptyTrash, addFolder, renameFolder, deleteFolder, BUILT_IN_FOLDERS, type LibFile } from '../../src/library.js';
import { getThreads, getThread, saveThread, deleteThread, getCurrentThreadId, busyChatIds, threadsChanged } from '../../src/threads.js';

import { personNow } from './clock.js';

const KIND_LABEL: Record<ItemKind, PlanLine['kind']> = { task: 'Task', event: 'Event', goal: 'Goal', project: 'Project', note: 'Note' };

const today = () => ymd(personNow());

const plus = (days: number) => {
  const d = personNow();
  d.setDate(d.getDate() + days);
  return ymd(d);
};

function fmtDate(d?: string): string {
  if (!d) return '';
  const dt = new Date(d + 'T12:00');
  if (Number.isNaN(dt.getTime())) return d;
  const t = today();
  if (d === t) return 'Today';
  if (d === plus(1)) return 'Tomorrow';
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function fmtTime(tm?: string): string {
  if (!tm) return '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(tm);
  if (!m) return tm;
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] === '00' ? '' : ':' + m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

/* 5B (his call, Oct 19): people read "7 pm", never "19:00". Tool fields stay
   HH:MM; anything Eumae SAYS is put back into a human clock. Skips ranges of
   digits that are not times (ratios like 3:2 stay, since the minutes must be
   two digits) and anything already followed by am/pm. */
export function humanTimes(text: string): string {
  return text.replace(/(^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?!\d|:\d)(?!\s?(?:[aApP]\.?[mM]\b))/g, (_m, pre, hh, mm) => {
    const h = Number(hh);
    return `${pre}${h % 12 || 12}${mm === '00' ? '' : ':' + mm} ${h < 12 ? 'am' : 'pm'}`;
  });
}

const GUESS_WORD: Record<string, string> = { due: 'due date', time: 'time', estimate: 'how long', priority: 'priority', repeat: 'repeat', date: 'date', start: 'start time', end: 'end time', target_date: 'target date', target: 'target', pace: 'pace', milestones: 'milestones', location: 'place', subtasks: 'steps', list: 'list', type: 'type' };

function guessOf(x: Args): string | undefined {
  const g: string[] = Array.isArray(x.guessed) ? x.guessed.filter((k: unknown) => typeof k === 'string' && x[k as string] !== undefined && x[k as string] !== '') : [];
  return g.length ? [...new Set(g.map((k) => GUESS_WORD[k] ?? k.replace(/_/g, ' ')))].join(', ') : undefined;
}

const join = (...parts: (string | false | undefined | null)[]) => parts.filter(Boolean).join(' · ');

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function esc(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** A note body from plain text: the title as the first block, then one block
 *  per paragraph — the shape the note editor writes. */
function noteHtml(title: string, body?: string): string {
  const paras = (body ?? '').split(/\n{2,}|\r?\n/).map((p) => p.trim()).filter(Boolean);
  return [`<div>${esc(title)}</div>`, ...paras.map((p) => `<div>${esc(p)}</div>`)].join('');
}

function titleOfKind(kind: ItemKind, id: string): string | undefined {
  switch (kind) {
    case 'task':
      return getTask(id)?.t;
    case 'event':
      return getEvent(id)?.t;
    case 'goal':
      return getGoals().find((g) => g.id === id)?.t;
    case 'project':
      return getProject(id)?.n;
    case 'note': {
      const n = getNote(id);
      return n ? titleOf(n) : undefined;
    }
  }
}

function exists(kind: ItemKind, id: string): boolean {
  return titleOfKind(kind, id) !== undefined;
}

function missing(kind: ItemKind, id: string): string {
  return `No ${kind} with id "${id}". Find the right id with search_items or list_items; never guess one.`;
}

function checkProject(p: unknown, ctx: StageCtx, at: string): string | null {
  if (p === undefined || p === null || p === '') return null;
  const id = String(p);
  if (ctx.refs.has(id) || getProject(id)) return null;
  return `${at}: no project "${id}". Use an existing project id, or create_projects with that ref earlier in this plan.`;
}

function checkGoal(g: unknown, ctx: StageCtx, at: string): string | null {
  if (g === undefined || g === null || g === '') return null;
  const id = String(g);
  if (ctx.refs.has(id) || getGoals().some((x) => x.id === id)) return null;
  return `${at}: no goal "${id}". Use an existing goal id, or create_goals with that ref earlier in this plan.`;
}

function resolveGoal(g: unknown, ctx: RunCtx): string | undefined {
  if (g === undefined || g === null || g === '') return undefined;
  const id = String(g);
  return ctx.refs.get(id) ?? (getGoals().some((x) => x.id === id) ? id : undefined);
}

function resolveProject(p: unknown, ctx: RunCtx): string | undefined {
  if (p === undefined || p === null || p === '') return undefined;
  const id = String(p);
  return ctx.refs.get(id) ?? (getProject(id) ? id : undefined);
}

function resolveList(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return 'inbox';
  const want = String(v).trim().toLowerCase();
  const l = getLists().find((x) => x.id.toLowerCase() === want || x.n.toLowerCase() === want);
  return l ? l.id : null;
}

function listError(v: unknown, at: string): string | null {
  if (resolveList(v) !== null) return null;
  return `${at}: no task list "${v}". Lists: ${getLists().map((l) => l.n).join(', ')}. Use create_list first if a new one is wanted.`;
}

function weekdays(v: unknown): number[] | undefined {
  return Array.isArray(v) && v.length ? [...new Set(v.map(Number))].sort() : undefined;
}

function milestones(v: unknown): Milestone[] | undefined {
  if (!Array.isArray(v) || !v.length) return undefined;
  return v.map((m: Args) => newMilestone(String(m.title).trim(), m.date ?? ''));
}

/* ───────────────────────── reads ───────────────────────── */
const taskRow = (t: Task) => ({ id: t.id, title: t.t, done: !!t.d, due: t.due, time: t.tm, priority: t.pr, list: t.list, project: projectOf('task', t.id)?.n, goal: goalOf('task', t.id)?.t, ...(t.cl?.length ? { checklist: `${t.cl.filter((c) => c.d).length}/${t.cl.length} ticked` } : {}) });

const eventRow = (e: CalEvent) => ({ id: e.id, title: e.t, date: e.d, start: e.allDay ? undefined : e.tm, end: e.end, all_day: !!e.allDay, repeats: e.rep?.f, location: e.loc, importance: importanceOf(e), goal: e.id ? goalOf('event', e.id)?.t : undefined });

const goalRow = (g: Goal) => ({ id: g.id, title: g.t, status: g.st, percent: goalPct(g), progress: goalCount(g) || undefined, target_date: g.td || undefined, steps: GOAL_KINDS.reduce((n, k) => n + goalLinkedIds(g.id, k).length, 0) || undefined });

function verifyTask(t: Args, at: string, ctx: StageCtx): string | null {
  if (t.time && !t.due) return `${at}.time needs a due date. If it happens at a time, it is an event (create_events).`;
  if (t.repeat && t.repeat !== 'none' && !t.due) return `${at}.repeat needs a due date to repeat from.`;
  if (t.repeat_days?.length && t.repeat !== 'weekly') return `${at}.repeat_days only works with repeat "weekly".`;
  if (t.repeat_until && t.due && t.repeat_until < t.due) return `${at}.repeat_until is before the due date.`;
  if (/\n/.test(t.title)) return `${at}.title has several lines. Make each line its own task.`;
  return listError(t.list, `${at}.list`) ?? checkProject(t.project, ctx, `${at}.project`) ?? checkGoal(t.goal, ctx, `${at}.goal`);
}

function taskDetail(t: Args): string {
  return join(t.due && fmtDate(t.due), t.time && `by ${fmtTime(t.time)}`, t.estimate && `${t.estimate} min`, t.priority && t.priority !== 'none' && t.priority, t.repeat && t.repeat !== 'none' && `repeats ${t.repeat}`, t.subtasks?.length && plural(t.subtasks.length, 'subtask'), t.checklist?.length && `checklist of ${plural(t.checklist.length, 'line')}`);
}

function verifyEvent(e: Args, at: string, ctx: StageCtx | null): string | null {
  if (e.all_day && (e.start || e.end)) return `${at}: an all-day event has no start or end time.`;
  if (e.end && e.start && e.end <= e.start) return `${at}.end must be after start.`;
  if (e.end && !e.start && !e.all_day) return `${at}.end needs a start time.`;
  if (e.repeat_days?.length && e.repeat !== 'weekly') return `${at}.repeat_days only works with repeat "weekly".`;
  if (e.repeat_until && e.date && e.repeat_until < e.date) return `${at}.repeat_until is before the date.`;
  return ctx ? checkProject(e.project, ctx, `${at}.project`) ?? checkGoal(e.goal, ctx, `${at}.goal`) : null;
}

function eventDetail(e: Args): string {
  return join(fmtDate(e.date), e.all_day ? 'all day' : e.start && (e.end ? `${fmtTime(e.start)}–${fmtTime(e.end)}` : fmtTime(e.start)), e.location, e.type && e.type !== 'other' && e.type, e.repeat && e.repeat !== 'none' && `repeats ${e.repeat}`);
}

function repeatOf(e: Args): CalEvent['rep'] {
  if (!e.repeat || e.repeat === 'none') return undefined;
  return { f: e.repeat, ...(weekdays(e.repeat_days) ? { days: weekdays(e.repeat_days) } : {}), ...(e.repeat_until ? { until: e.repeat_until } : {}) };
}

function verifyGoal(g: Args, at: string, ctx: StageCtx | null): string | null {
  if ((g.unit || g.current !== undefined) && g.target === undefined) return `${at}: unit and current need a target number.`;
  if (g.pace !== undefined && !g.pace_per) return `${at}.pace needs pace_per (week or month).`;
  return ctx ? checkProject(g.project, ctx, `${at}.project`) : null;
}

/* ───────────────────────── changes ───────────────────────── */
const checkLines = (x: unknown): string[] => (Array.isArray(x) ? x.map((v) => String(v).trim()).filter(Boolean) : []);

function checklistOf(x: unknown): { t: string; d: boolean }[] {
  return checkLines(x).map((t) => ({ t, d: false }));
}

const CHECK_KEYS = ['checklist', 'checklist_add', 'checklist_tick', 'checklist_untick', 'checklist_remove'];

const changeList = (c: Args) =>
  Object.entries(c)
    .map(([k, v]) => (v === '' ? `clear ${k.replace('_', ' ')}` : `${k.replace('_', ' ')} → ${k === 'due' || k === 'date' || k.endsWith('_date') || k === 'repeat_until' ? fmtDate(String(v)) : k === 'time' || k === 'start' || k === 'end' ? fmtTime(String(v)) : Array.isArray(v) ? v.join(', ') : String(v)}`))
    .join(' · ');

const emptyChange = (c: Args | undefined) => (!c || !Object.keys(c).length ? 'changes is empty. Name at least one field to change.' : null);

/* ─────────────── Wave 2a: lists, subtasks, events, projects, chats ─────────────── */
function listById(v: unknown) {
  const want = String(v ?? '').trim().toLowerCase();
  return getLists().find((x) => x.id.toLowerCase() === want || x.n.toLowerCase() === want);
}

/* A chat Eumae may be talking in must never be deleted from under it: the
   reply would write it straight back. src/threads.ts knows which those are —
   the open Chat thread and any thread an office tab has open on the device,
   or the chat this request is answering in on the server (S6) — so nothing
   here touches localStorage directly. */
function busyChat(id: string): boolean {
  return busyChatIds().includes(id);
}

const chatTitle = (id: string) => getThread(id)?.title;

const noChat = (id: string) => `No chat with id "${id}". Find it with list_chats; never guess one.`;

/* ───────────────────────── wave 2b: Library ───────────────────────── */
const fileById = (id: string): LibFile | undefined => getFiles().find((f) => f.id === id);

const noFile = (id: string) => `No file with id "${id}". Find it with list_files; never guess one.`;

const folderIn = (name: string) => allFolders().find((f) => f.toLowerCase() === String(name).trim().toLowerCase());

const fileRow = (f: LibFile) => ({ id: f.id, title: f.t, kind: f.k, status: f.st, version: f.v, folder: folderOf(f), favorite: getFavs().includes(f.id) || undefined, made: ymd(new Date(f.createdAt)) });

const fileVerify = (a: Args) => {
  for (const id of a.ids) if (!fileById(id)) return noFile(id);
  return null;
};

const fileLines = (verb: PlanLine['verb'], detail?: string) => (a: Args) => a.ids.map((id: string) => ({ kind: 'File' as const, verb, text: fileById(id)?.t ?? id, detail }));

const IMPLS: ActionImpl[] = [
  {
    name: 'get_overview',
    run: () => {
      const t = today();
      const tm = plus(1);
      const tasks = getTasks();
      const open = tasks.filter((x) => !x.d);
      return {
        ok: true,
        summary: 'Read the overview',
        data: {
          today: t,
          tomorrow: tm,
          overdue_tasks: open.filter((x) => isOverdue(x, personNow())).map(taskRow),
          today_tasks: open.filter((x) => x.due === t && !isOverdue(x, personNow())).map(taskRow),
          /* Ended, unanswered: the person has not said whether they attended. */
          events_awaiting_attendance: toConfirm(personNow()).map(({ ev, day }) => ({ id: ev.id, title: ev.t, date: day, time: ev.tm })),
          today_events: dayEvents(t).map(eventRow),
          tomorrow_tasks: open.filter((x) => x.due === tm).map(taskRow),
          tomorrow_events: dayEvents(tm).map(eventRow),
          undated_open_tasks: open.filter((x) => !x.due).length,
          active_goals: getGoals().filter(isActiveGoal).map(goalRow),
          projects: getProjects().map((p) => ({ id: p.id, name: p.n, due: p.due, items: (p.links ?? []).length, progress: projectCountLabel(p) })),
          task_lists: getLists().map((l) => ({ id: l.id, name: l.n })),
        },
      };
    },
  },
  {
    name: 'search_items',
    run: (a) => {
      const q = String(a.query).toLowerCase().trim();
      const want = (k: ItemKind) => !a.kinds?.length || a.kinds.includes(k);
      const hit = (t: string) => t.toLowerCase().includes(q) || q.split(/\s+/).every((w) => t.toLowerCase().includes(w));
      const out: Args[] = [];
      if (want('task')) getTasks().filter((x) => hit(x.t)).forEach((x) => out.push({ kind: 'task', ...taskRow(x) }));
      if (want('event')) getEvents().filter((x) => hit(x.t)).forEach((x) => out.push({ kind: 'event', ...eventRow(x) }));
      if (want('goal')) getGoals().filter((x) => hit(x.t)).forEach((x) => out.push({ kind: 'goal', ...goalRow(x) }));
      if (want('project')) getProjects().filter((x) => hit(x.n + ' ' + x.d)).forEach((x) => out.push({ kind: 'project', id: x.id, name: x.n, due: x.due }));
      if (want('note')) getNotes().filter((x) => hit(titleOf(x) + ' ' + noteText(x))).forEach((x) => out.push({ kind: 'note', id: x.id, title: titleOf(x) }));
      return { ok: true, summary: `Found ${plural(out.length, 'match')}`, data: { matches: out.slice(0, 25), more: Math.max(0, out.length - 25) } };
    },
  },
  {
    name: 'list_items',
    verify: (a) => (a.project && !getProject(a.project) ? missing('project', a.project) : a.goal && !getGoals().some((g) => g.id === a.goal) ? missing('goal', a.goal) : a.goal && !GOAL_KINDS.includes(a.kind) ? 'Only tasks, events and notes sit under a goal.' : a.from && a.to && a.to < a.from ? '"to" is before "from".' : null),
    run: (a) => {
      const inProject = (k: LinkKind) => {
        const p = a.project ? new Set(linkedIds(a.project, k)) : null;
        const g = a.goal && GOAL_KINDS.includes(k as GoalLinkKind) ? new Set(goalLinkedIds(a.goal, k as GoalLinkKind)) : null;
        return p && g ? new Set([...p].filter((x) => g.has(x))) : (p ?? g);
      };
      let rows: unknown[] = [];
      if (a.kind === 'task') {
        const only = inProject('task');
        const st = a.status ?? 'open';
        rows = getTasks()
          .filter((t) => (st === 'all' ? true : st === 'done' ? !!t.d : !t.d))
          .filter((t) => (!a.from || (t.due && t.due >= a.from)) && (!a.to || (t.due && t.due <= a.to)))
          .filter((t) => !only || only.has(t.id))
          .map(taskRow);
      } else if (a.kind === 'event') {
        const only = inProject('event');
        if (a.from || a.to) {
          const from = a.from ?? today();
          const to = a.to ?? from;
          const out: CalEvent[] = [];
          for (let d = new Date(from + 'T12:00'); ymd(d) <= to && out.length < 200; d.setDate(d.getDate() + 1)) out.push(...dayEvents(ymd(d)));
          rows = out.filter((e) => !only || only.has(e.id!)).map(eventRow);
        } else {
          rows = getEvents().filter((e) => !only || only.has(e.id!)).map(eventRow);
        }
      } else if (a.kind === 'goal') {
        const only = inProject('goal');
        const st = a.status ?? 'active';
        rows = getGoals()
          .filter((g) => (st === 'all' ? true : st === 'done' ? g.st === 'completed' : st === 'let-go' ? g.st === 'let-go' : isActiveGoal(g)))
          .filter((g) => !only || only.has(g.id))
          .map(goalRow);
      } else if (a.kind === 'project') {
        rows = getProjects().map((p) => ({ id: p.id, name: p.n, description: p.d, due: p.due, items: (p.links ?? []).length }));
      } else {
        const only = inProject('note');
        rows = getNotes().filter((n) => !only || only.has(n.id)).map((n) => ({ id: n.id, title: titleOf(n), updated: ymd(new Date(n.updatedAt)) }));
      }
      return { ok: true, summary: `Listed ${plural(rows.length, a.kind)}`, data: { items: rows.slice(0, 50), more: Math.max(0, rows.length - 50) } };
    },
  },
  {
    name: 'read_item',
    verify: (a) => (exists(a.kind, a.id) ? null : missing(a.kind, a.id)),
    run: (a) => {
      const id = String(a.id);
      let data: unknown;
      if (a.kind === 'task') {
        const t = getTask(id)!;
        data = { ...taskRow(t), goal: goalOf('task', id)?.t, estimate_min: t.est, repeat: t.rep, repeat_days: t.repDays, repeat_until: t.repUntil, subtasks: (t.sub ?? []).map((x, i) => ({ index: i, title: x.t, done: !!x.d })), checklist: (t.cl ?? []).map((x, i) => ({ index: i, text: x.t, done: x.d })) };
      } else if (a.kind === 'event') {
        const e = getEvent(id)!;
        data = { ...eventRow(e), type: e.type, notes: e.note, repeat: e.rep, skipped_dates: e.skip, project: projectOf('event', id)?.n, goal: goalOf('event', id)?.t };
      } else if (a.kind === 'goal') {
        const g = getGoals().find((x) => x.id === id)!;
        data = { ...goalRow(g), why: g.d, target: g.tgt, unit: g.unit, current: g.cur, pace: g.pace, milestones: g.ms, project: projectOf('goal', id)?.n, items: GOAL_KINDS.flatMap((k) => goalLinkedIds(id, k).map((iid) => ({ kind: k, id: iid, title: titleOfKind(k, iid) })).filter((x) => x.title !== undefined)) };
      } else if (a.kind === 'project') {
        const p = getProject(id)!;
        const items = (p.links ?? []).map((l) => ({ kind: l.k, id: l.id, title: LINKABLE.includes(l.k) ? titleOfKind(l.k as ItemKind, l.id) : undefined })).filter((x) => x.title !== undefined);
        data = { id: p.id, name: p.n, description: p.d, due: p.due, milestones: p.ms, items };
      } else {
        const n = getNote(id)!;
        const text = noteText(n);
        data = { id: n.id, title: titleOf(n), text: text.length > 8000 ? text.slice(0, 8000) + '…' : text, project: projectOf('note', id)?.n, goal: goalOf('note', id)?.t };
      }
      return { ok: true, summary: `Read ${a.kind} "${titleOfKind(a.kind, id)}"`, data };
    },
  },
  {
    name: 'find_free_time',
    run: (a) => {
      const m = (tm: string) => Number(tm.slice(0, 2)) * 60 + Number(tm.slice(3, 5));
      const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
      const busy: [number, number][] = [];
      for (const e of dayEvents(a.date)) {
        if (e.allDay || !/^\d{1,2}:\d{2}$/.test(e.tm)) continue;
        const st = m(e.tm.padStart(5, '0'));
        const en = e.end && /^\d{2}:\d{2}$/.test(e.end) ? m(e.end) : st + 60;
        busy.push([st, Math.max(en, st + 15)]);
      }
      for (const t of getTasks()) {
        if (t.d || t.due !== a.date || !t.tm) continue;
        const st = m(t.tm);
        busy.push([st, st + (t.est ?? 30)]);
      }
      busy.sort((x, y) => x[0] - y[0]);
      const start = m(a.from ?? '08:00');
      const end = m(a.to ?? '20:00');
      const slots: { start: string; end: string }[] = [];
      let cur = start;
      for (const [bs, be] of busy) {
        if (bs - cur >= a.minutes && bs <= end) slots.push({ start: hhmm(cur), end: hhmm(Math.min(bs, end)) });
        cur = Math.max(cur, be);
      }
      if (end - cur >= a.minutes) slots.push({ start: hhmm(cur), end: hhmm(end) });
      return { ok: true, summary: `Found ${plural(slots.length, 'open slot')} on ${a.date}`, data: { date: a.date, slots } };
    },
  },
  {
    name: 'open_item',
    verify: (a) => (exists(a.kind, a.id) ? null : missing(a.kind, a.id)),
    run: (a) => ({ ok: true, summary: `Opened ${a.kind} "${titleOfKind(a.kind, a.id)}"`, open: { k: a.kind, id: a.id } }),
  },
  {
    name: 'create_tasks',
    verify: (a, ctx) => {
      for (let i = 0; i < a.tasks.length; i++) {
        const e = verifyTask(a.tasks[i], `tasks[${i}]`, ctx);
        if (e) return e;
      }
      return null;
    },
    preview: (a) => a.tasks.map((t: Args) => ({ kind: 'Task', verb: 'Create', text: t.title.trim(), detail: taskDetail(t) || undefined, guess: guessOf(t) })),
    run: (a, ctx) => {
      const touched: Result['touched'] = [];
      for (const t of a.tasks as Args[]) {
        const base = createTask(t.title.trim());
        const task: Task = {
          ...base,
          ...(t.due ? { due: t.due } : {}),
          ...(t.time ? { tm: t.time } : {}),
          ...(t.estimate ? { est: t.estimate } : {}),
          pr: t.priority ?? 'none',
          list: resolveList(t.list) ?? 'inbox',
          ...(t.repeat && t.repeat !== 'none' ? { rep: t.repeat } : {}),
          ...(weekdays(t.repeat_days) ? { repDays: weekdays(t.repeat_days) } : {}),
          ...(t.repeat_until ? { repUntil: t.repeat_until } : {}),
          sub: (t.subtasks ?? []).map((x: string) => ({ t: x.trim(), d: 0 as const })).filter((x: { t: string }) => x.t),
        };
        const cl = checklistOf(t.checklist);
        if (cl.length) task.cl = cl;
        saveTask(task);
        const pid = resolveProject(t.project, ctx);
        if (pid) linkItem(pid, 'task', task.id);
        const gid = resolveGoal(t.goal, ctx);
        if (gid) linkToGoal(gid, 'task', task.id);
        touched.push({ kind: 'task', id: task.id, title: task.t });
      }
      return { ok: true, summary: `Created ${plural(touched.length, 'task')}`, touched, data: { created: touched } };
    },
  },
  {
    name: 'create_events',
    verify: (a, ctx) => {
      for (let i = 0; i < a.events.length; i++) {
        const e = a.events[i];
        if (!e.all_day && !e.start) return `events[${i}] needs a start time, or all_day true. If no time was given, ask the person.`;
        const err = verifyEvent(e, `events[${i}]`, ctx);
        if (err) return err;
      }
      return null;
    },
    preview: (a) => a.events.map((e: Args) => ({ kind: 'Event', verb: 'Create', text: e.title.trim(), detail: eventDetail(e), guess: guessOf(e) })),
    run: (a, ctx) => {
      const touched: Result['touched'] = [];
      for (const e of a.events as Args[]) {
        const saved = saveEvent({
          d: e.date,
          tm: e.all_day ? '' : e.start,
          t: e.title.trim(),
          ...(e.end ? { end: e.end } : {}),
          ...(e.all_day ? { allDay: true } : {}),
          ...(e.location ? { loc: e.location } : {}),
          type: e.type ?? 'other',
          ...(e.importance && e.importance !== 'should' ? { imp: e.importance } : {}),
          ...(repeatOf(e) ? { rep: repeatOf(e) } : {}),
          ...(e.notes ? { note: e.notes } : {}),
        });
        const pid = resolveProject(e.project, ctx);
        if (pid) linkItem(pid, 'event', saved.id!);
        const gid = resolveGoal(e.goal, ctx);
        if (gid) linkToGoal(gid, 'event', saved.id!);
        touched.push({ kind: 'event', id: saved.id!, title: saved.t });
      }
      return { ok: true, summary: `Created ${plural(touched.length, 'event')}`, touched, data: { created: touched } };
    },
  },
  {
    name: 'create_goals',
    verify: (a, ctx) => {
      const refs = a.goals.map((g: Args) => g.ref).filter(Boolean);
      if (new Set(refs).size !== refs.length) return 'Two goals share a ref. Give each its own.';
      for (let i = 0; i < a.goals.length; i++) {
        const e = verifyGoal(a.goals[i], `goals[${i}]`, ctx);
        if (e) return e;
      }
      return null;
    },
    preview: (a) =>
      a.goals.map((g: Args) => ({
        kind: 'Goal',
        verb: 'Create',
        text: g.title.trim(),
        detail: join(g.target !== undefined && `${g.current ?? 0} of ${g.target}${g.unit ? ' ' + g.unit : ''}`, g.target_date && `by ${fmtDate(g.target_date)}`, g.pace && `${g.pace} per ${g.pace_per}`, g.milestones?.length && plural(g.milestones.length, 'milestone')) || undefined,
        guess: guessOf(g),
      })),
    run: (a, ctx) => {
      const touched: Result['touched'] = [];
      for (const g of a.goals as Args[]) {
        const base = createGoal(g.title.trim());
        const goal: Goal = {
          ...base,
          d: g.why ?? '',
          td: g.target_date ?? '',
          ...(g.target !== undefined ? { tgt: g.target, cur: g.current ?? 0 } : {}),
          ...(g.unit ? { unit: g.unit } : {}),
          ...(g.pace ? { pace: { n: g.pace, per: g.pace_per } } : {}),
          ...(milestones(g.milestones) ? { ms: milestones(g.milestones) } : {}),
        };
        saveGoal(goal);
        const pid = resolveProject(g.project, ctx);
        if (pid) linkItem(pid, 'goal', goal.id);
        if (g.ref) ctx.refs.set(g.ref, goal.id);
        touched.push({ kind: 'goal', id: goal.id, title: goal.t });
      }
      return { ok: true, summary: `Created ${plural(touched.length, 'goal')}`, touched, data: { created: touched.map((t, i) => ({ ...t, ref: a.goals[i].ref })) } };
    },
  },
  {
    name: 'create_projects',
    verify: (a) => {
      const refs = a.projects.map((p: Args) => p.ref).filter(Boolean);
      if (new Set(refs).size !== refs.length) return 'Two projects share a ref. Give each its own.';
      return null;
    },
    preview: (a) => a.projects.map((p: Args) => ({ kind: 'Project', verb: 'Create', text: p.name.trim(), detail: join(p.due && `due ${fmtDate(p.due)}`, p.milestones?.length && plural(p.milestones.length, 'phase'), p.description) || undefined })),
    run: (a, ctx) => {
      const touched: Result['touched'] = [];
      for (const p of a.projects as Args[]) {
        const base = createProject(p.name.trim());
        saveProject({ ...base, d: p.description ?? '', ...(p.due ? { due: p.due } : {}), ...(milestones(p.milestones) ? { ms: milestones(p.milestones) } : {}) });
        if (p.ref) ctx.refs.set(p.ref, base.id);
        touched.push({ kind: 'project', id: base.id, title: base.n });
      }
      return { ok: true, summary: `Created ${plural(touched.length, 'project')}`, touched, data: { created: touched.map((t, i) => ({ ...t, ref: a.projects[i].ref })) } };
    },
  },
  {
    name: 'create_notes',
    verify: (a, ctx) => {
      for (let i = 0; i < a.notes.length; i++) {
        const e = checkProject(a.notes[i].project, ctx, `notes[${i}].project`) ?? checkGoal(a.notes[i].goal, ctx, `notes[${i}].goal`);
        if (e) return e;
      }
      return null;
    },
    preview: (a) => a.notes.map((n: Args) => ({ kind: 'Note', verb: 'Create', text: n.title.trim(), detail: n.body ? `${n.body.trim().split(/\s+/).length} words` : undefined })),
    run: (a, ctx) => {
      const touched: Result['touched'] = [];
      for (const n of a.notes as Args[]) {
        const base = createNote(n.title.trim());
        saveNote({ ...base, body: noteHtml(n.title.trim(), n.body) });
        const pid = resolveProject(n.project, ctx);
        if (pid) linkItem(pid, 'note', base.id);
        const gid = resolveGoal(n.goal, ctx);
        if (gid) linkToGoal(gid, 'note', base.id);
        touched.push({ kind: 'note', id: base.id, title: n.title.trim() });
      }
      return { ok: true, summary: `Created ${plural(touched.length, 'note')}`, touched, data: { created: touched } };
    },
  },
  {
    name: 'create_list',
    verify: (a) => (getLists().some((l) => l.n.toLowerCase() === a.name.trim().toLowerCase()) ? `A list named "${a.name}" already exists.` : null),
    preview: (a) => [{ kind: 'List', verb: 'Create', text: a.name.trim() }],
    run: (a) => {
      const l = addList(a.name.trim());
      return l ? { ok: true, summary: `Created list "${l.n}"`, data: { id: l.id, name: l.n } } : { ok: false, summary: 'List not created', error: 'That list could not be made (empty or already there).' };
    },
  },
  {
    name: 'set_skin',
    preview: (a) =>
      a.skin === 'yc'
        ? [{ kind: 'Skin', verb: 'Set', text: 'YC', detail: 'on the home screen' }]
        : [{ kind: 'Skin', verb: 'Set', text: 'No skin', detail: 'home screen back to its usual look' }],
    /* S7: the skin lives on the device (src/skin.ts), so the server's approve
       only decides; the browser applies this step and the receipt says where. */
    run: (a) => ({
      ok: true,
      summary: a.skin === 'yc' ? 'Home screen is wearing the YC skin (on this device)' : 'Took the skin off the home screen (on this device)',
      device: { act: 'skin', skin: a.skin },
    }),
  },
  {
    name: 'update_task',
    verify: (a) => {
      if (!getTask(a.id)) return missing('task', a.id);
      const t = getTask(a.id)!;
      const merged = { title: a.changes.title ?? t.t, due: a.changes.due ?? t.due, time: a.changes.time ?? t.tm, repeat: a.changes.repeat ?? t.rep, repeat_days: a.changes.repeat_days ?? t.repDays, list: a.changes.list };
      const n = (t.cl ?? []).length;
      for (const k of ['checklist_tick', 'checklist_untick', 'checklist_remove']) {
        const bad = (a.changes[k] ?? []).find((i: number) => i >= n);
        if (bad !== undefined) return `changes.${k}: line ${bad} is not on the checklist (it has ${plural(n, 'line')}, index from 0). Read the task with read_item first.`;
      }
      if (a.changes.checklist !== undefined && ['checklist_tick', 'checklist_untick', 'checklist_remove'].some((k) => a.changes[k]?.length)) return 'changes.checklist replaces the whole list, so it cannot be mixed with checklist_tick, checklist_untick or checklist_remove in one call.';
      return emptyChange(a.changes) ?? verifyTask({ ...merged, due: merged.due || undefined, time: merged.time || undefined }, 'changes', { refs: new Set() });
    },
    preview: (a) => {
      const t = getTask(a.id);
      const name = t?.t ?? a.id;
      const on = `on ${name}`;
      const c = a.changes;
      const rest = Object.fromEntries(Object.entries(c).filter(([k]) => !CHECK_KEYS.includes(k)));
      const cl = t?.cl ?? [];
      const lines: PlanLine[] = Object.keys(rest).length ? [{ kind: 'Task', verb: 'Edit', text: name, detail: changeList(rest) }] : [];
      if (c.checklist !== undefined) {
        const set = checkLines(c.checklist);
        if (!set.length) lines.push({ kind: 'Checklist line', verb: 'Remove', text: `all ${plural(cl.length, 'line')}`, detail: on });
        else {
          if (cl.length) lines.push({ kind: 'Checklist line', verb: 'Remove', text: `the old ${plural(cl.length, 'line')}`, detail: on });
          for (const x of set) lines.push({ kind: 'Checklist line', verb: 'Add', text: x, detail: on });
        }
      }
      for (const i of c.checklist_tick ?? []) lines.push({ kind: 'Checklist line', verb: 'Tick', text: cl[i]?.t ?? `line ${i}`, detail: on });
      for (const i of c.checklist_untick ?? []) lines.push({ kind: 'Checklist line', verb: 'Untick', text: cl[i]?.t ?? `line ${i}`, detail: on });
      for (const i of c.checklist_remove ?? []) lines.push({ kind: 'Checklist line', verb: 'Remove', text: cl[i]?.t ?? `line ${i}`, detail: on });
      for (const x of checkLines(c.checklist_add)) lines.push({ kind: 'Checklist line', verb: 'Add', text: x, detail: on });
      return lines.length ? lines : [{ kind: 'Task', verb: 'Edit', text: name, detail: changeList(c) }];
    },
    run: (a) => {
      const t = getTask(a.id);
      if (!t) return { ok: false, summary: 'Task not found', error: missing('task', a.id) };
      const c = a.changes;
      const next: Task = { ...t };
      if (c.title !== undefined) next.t = c.title.trim();
      if (c.due !== undefined) c.due ? (next.due = c.due) : (delete next.due, delete next.tm);
      if (c.time !== undefined) c.time ? (next.tm = c.time) : delete next.tm;
      if (c.estimate !== undefined) c.estimate ? (next.est = c.estimate) : delete next.est;
      if (c.priority !== undefined) next.pr = c.priority;
      if (c.list !== undefined) next.list = resolveList(c.list) ?? next.list;
      if (c.repeat !== undefined) c.repeat === 'none' ? (delete next.rep, delete next.repDays, delete next.repUntil) : (next.rep = c.repeat);
      if (c.repeat_days !== undefined) next.repDays = weekdays(c.repeat_days);
      if (c.repeat_until !== undefined) c.repeat_until ? (next.repUntil = c.repeat_until) : delete next.repUntil;
      if (CHECK_KEYS.some((k) => c[k] !== undefined)) {
        let cl = c.checklist !== undefined ? checklistOf(c.checklist) : (t.cl ?? []).map((x) => ({ ...x }));
        const tick = new Set<number>(c.checklist_tick ?? []);
        const untick = new Set<number>(c.checklist_untick ?? []);
        const drop = new Set<number>(c.checklist_remove ?? []);
        cl = cl.map((x, i) => (tick.has(i) ? { ...x, d: true } : untick.has(i) ? { ...x, d: false } : x)).filter((_, i) => !drop.has(i));
        cl = [...cl, ...checklistOf(c.checklist_add)];
        if (cl.length) next.cl = cl;
        else delete next.cl;
      }
      saveTask(next);
      return { ok: true, summary: `Updated task "${next.t}"`, touched: [{ kind: 'task', id: next.id, title: next.t }] };
    },
  },
  {
    name: 'update_event',
    verify: (a) => {
      const e = getEvent(a.id);
      if (!e) return missing('event', a.id);
      const c = a.changes;
      const allDay = c.all_day ?? !!e.allDay;
      const merged = { all_day: allDay, start: allDay ? undefined : (c.start ?? (e.tm || undefined)), end: allDay ? undefined : c.end === '' ? undefined : (c.end ?? e.end), date: c.date ?? e.d, repeat: c.repeat ?? e.rep?.f, repeat_days: c.repeat_days, repeat_until: c.repeat_until || undefined };
      if (!allDay && !merged.start) return 'changes: a timed event needs a start time.';
      return emptyChange(c) ?? verifyEvent(merged, 'changes', null);
    },
    preview: (a) => [{ kind: 'Event', verb: 'Edit', text: getEvent(a.id)?.t ?? a.id, detail: changeList(a.changes) }],
    run: (a) => {
      const e = getEvent(a.id);
      if (!e) return { ok: false, summary: 'Event not found', error: missing('event', a.id) };
      const c = a.changes;
      const next: CalEvent = { ...e };
      if (c.title !== undefined) next.t = c.title.trim();
      if (c.date !== undefined) next.d = c.date;
      if (c.all_day === true) {
        next.allDay = true;
        next.tm = '';
        delete next.end;
      } else if (c.all_day === false) delete next.allDay;
      if (c.start !== undefined) next.tm = c.start;
      if (c.end !== undefined) c.end ? (next.end = c.end) : delete next.end;
      if (c.location !== undefined) c.location ? (next.loc = c.location) : delete next.loc;
      if (c.type !== undefined) next.type = c.type;
      if (c.importance !== undefined) c.importance === 'should' ? delete next.imp : (next.imp = c.importance);
      if (c.notes !== undefined) c.notes ? (next.note = c.notes) : delete next.note;
      if (c.repeat !== undefined || c.repeat_days !== undefined || c.repeat_until !== undefined) {
        const f = c.repeat ?? e.rep?.f ?? 'none';
        next.rep = repeatOf({ repeat: f, repeat_days: c.repeat_days ?? e.rep?.days, repeat_until: c.repeat_until === '' ? undefined : (c.repeat_until ?? e.rep?.until) });
        if (!next.rep) delete next.rep;
      }
      saveEvent(next);
      return { ok: true, summary: `Updated event "${next.t}"`, touched: [{ kind: 'event', id: next.id!, title: next.t }] };
    },
  },
  {
    name: 'update_goal',
    verify: (a) => {
      const g = getGoals().find((x) => x.id === a.id);
      if (!g) return missing('goal', a.id);
      return emptyChange(a.changes) ?? verifyGoal({ ...a.changes, target: a.changes.target ?? g.tgt, pace_per: a.changes.pace_per ?? g.pace?.per }, 'changes', null);
    },
    preview: (a) => [{ kind: 'Goal', verb: 'Edit', text: getGoals().find((x) => x.id === a.id)?.t ?? a.id, detail: changeList(a.changes) }],
    run: (a) => {
      const g = getGoals().find((x) => x.id === a.id);
      if (!g) return { ok: false, summary: 'Goal not found', error: missing('goal', a.id) };
      const c = a.changes;
      const next: Goal = { ...g };
      if (c.title !== undefined) next.t = c.title.trim();
      if (c.why !== undefined) next.d = c.why;
      if (c.status !== undefined) next.st = c.status;
      if (c.target_date !== undefined) next.td = c.target_date;
      if (c.target !== undefined) next.tgt = c.target;
      if (c.unit !== undefined) next.unit = c.unit;
      if (c.current !== undefined) next.cur = c.current;
      if (c.pace !== undefined) next.pace = c.pace ? { n: c.pace, per: c.pace_per ?? g.pace?.per ?? 'week' } : undefined;
      saveGoal(next);
      return { ok: true, summary: `Updated goal "${next.t}"`, touched: [{ kind: 'goal', id: next.id, title: next.t }] };
    },
  },
  {
    name: 'update_project',
    verify: (a) => (getProject(a.id) ? emptyChange(a.changes) : missing('project', a.id)),
    preview: (a) => [{ kind: 'Project', verb: 'Edit', text: getProject(a.id)?.n ?? a.id, detail: changeList(a.changes) }],
    run: (a) => {
      const p = getProject(a.id);
      if (!p) return { ok: false, summary: 'Project not found', error: missing('project', a.id) };
      const c = a.changes;
      const next = { ...p, ...(c.name !== undefined ? { n: c.name.trim() } : {}), ...(c.description !== undefined ? { d: c.description } : {}) };
      if (c.due !== undefined) c.due ? (next.due = c.due) : delete next.due;
      saveProject(next);
      return { ok: true, summary: `Updated project "${next.n}"`, touched: [{ kind: 'project', id: next.id, title: next.n }] };
    },
  },
  {
    name: 'update_note',
    verify: (a) => {
      if (!getNote(a.id)) return missing('note', a.id);
      if (a.append && a.body) return 'Use append or body, not both.';
      if (!a.title && !a.append && !a.body) return 'Nothing to change: give title, append or body.';
      return null;
    },
    preview: (a) => [{ kind: 'Note', verb: 'Edit', text: (getNote(a.id) && titleOf(getNote(a.id)!)) ?? a.id, detail: join(a.title && `title → ${a.title}`, a.append && 'add text', a.body && 'replace text') }],
    run: (a) => {
      const n = getNote(a.id);
      if (!n) return { ok: false, summary: 'Note not found', error: missing('note', a.id) };
      const title = (a.title ?? titleOf(n)).trim();
      let body: string;
      if (a.body !== undefined) body = noteHtml(title, a.body);
      else {
        const rest = n.body.replace(/^<(div|p|h1|h2)[^>]*>[\s\S]*?<\/\1>/i, '');
        body = noteHtml(title) + rest + (a.append ? noteHtml('', a.append).replace(/^<div><\/div>/, '') : '');
      }
      saveNote({ ...n, title, body });
      return { ok: true, summary: `Updated note "${title}"`, touched: [{ kind: 'note', id: n.id, title }] };
    },
  },
  {
    name: 'complete_tasks',
    verify: (a) => {
      for (const id of a.ids) if (!getTask(id)) return missing('task', id);
      return null;
    },
    preview: (a) => a.ids.map((id: string) => ({ kind: 'Task', verb: a.done === false ? 'Reopen' : 'Complete', text: getTask(id)?.t ?? id })),
    run: (a) => {
      const done = a.done === false ? 0 : 1;
      const touched: Result['touched'] = [];
      for (const id of a.ids as string[]) {
        const t = getTask(id);
        if (!t) continue;
        saveTask({ ...t, d: done });
        touched.push({ kind: 'task', id, title: t.t });
      }
      return { ok: true, summary: `${done ? 'Completed' : 'Reopened'} ${plural(touched.length, 'task')}`, touched };
    },
  },
  {
    name: 'reschedule',
    verify: (a) => {
      for (const it of a.items) {
        if (!exists(it.kind, it.id)) return missing(it.kind, it.id);
        if (it.time && (it.kind === 'goal' || it.kind === 'project')) return `A ${it.kind} has no time; leave time out.`;
      }
      return null;
    },
    preview: (a) => a.items.map((it: Args) => ({ kind: KIND_LABEL[it.kind as ItemKind], verb: 'Move', text: titleOfKind(it.kind, it.id) ?? it.id, detail: join(`to ${fmtDate(it.date)}`, it.time && fmtTime(it.time)) })),
    run: (a) => {
      const touched: Result['touched'] = [];
      for (const it of a.items as Args[]) {
        if (it.kind === 'task') {
          const t = getTask(it.id);
          if (t) saveTask({ ...t, due: it.date, ...(it.time ? { tm: it.time } : {}) });
        } else if (it.kind === 'event') {
          const e = getEvent(it.id);
          if (e) {
            const next: CalEvent = { ...e, d: it.date };
            if (it.time && !e.allDay) {
              if (e.end && e.tm) {
                const m = (x: string) => Number(x.split(':')[0]) * 60 + Number(x.split(':')[1]);
                const dur = m(e.end) - m(e.tm);
                const en = Math.min(m(it.time) + dur, 23 * 60 + 59);
                next.end = `${String(Math.floor(en / 60)).padStart(2, '0')}:${String(en % 60).padStart(2, '0')}`;
              }
              next.tm = it.time;
            }
            saveEvent(next);
          }
        } else if (it.kind === 'goal') {
          const g = getGoals().find((x) => x.id === it.id);
          if (g) saveGoal({ ...g, td: it.date });
        } else {
          const p = getProject(it.id);
          if (p) saveProject({ ...p, due: it.date });
        }
        touched.push({ kind: it.kind, id: it.id, title: titleOfKind(it.kind, it.id) ?? it.id });
      }
      return { ok: true, summary: `Moved ${plural(touched.length, 'item')}`, touched };
    },
  },
  {
    name: 'add_subtasks',
    verify: (a) => (getTask(a.task_id) ? null : missing('task', a.task_id)),
    preview: (a) => a.subtasks.map((x: string) => ({ kind: 'Subtask', verb: 'Add', text: x.trim(), detail: `on ${getTask(a.task_id)?.t ?? a.task_id}` })),
    run: (a) => {
      const t = getTask(a.task_id);
      if (!t) return { ok: false, summary: 'Task not found', error: missing('task', a.task_id) };
      const sub = [...(t.sub ?? []), ...a.subtasks.map((x: string) => ({ t: x.trim(), d: 0 as const })).filter((x: { t: string }) => x.t)];
      saveTask({ ...t, sub });
      return { ok: true, summary: `Added ${plural(a.subtasks.length, 'subtask')} to "${t.t}"`, touched: [{ kind: 'task', id: t.id, title: t.t }] };
    },
  },
  {
    name: 'log_goal_progress',
    verify: (a) => {
      const g = getGoals().find((x) => x.id === a.goal_id);
      if (!g) return missing('goal', a.goal_id);
      if (!g.tgt) return 'That goal has no target number. Set one with update_goal first, or use milestones.';
      return null;
    },
    preview: (a) => {
      const g = getGoals().find((x) => x.id === a.goal_id);
      return [{ kind: 'Goal', verb: 'Log', text: g?.t ?? a.goal_id, detail: g ? `${a.amount >= 0 ? '+' : ''}${a.amount}${g.unit ? ' ' + g.unit : ''} → ${Math.max(0, (g.cur ?? 0) + a.amount)} of ${g.tgt}` : undefined }];
    },
    run: (a) => {
      const g = getGoals().find((x) => x.id === a.goal_id);
      if (!g) return { ok: false, summary: 'Goal not found', error: missing('goal', a.goal_id) };
      const cur = Math.max(0, (g.cur ?? 0) + a.amount);
      saveGoal({ ...g, cur, ...(g.st === 'not-started' && cur > 0 ? { st: 'in-progress' as const } : {}) });
      return { ok: true, summary: `Logged progress on "${g.t}": ${cur} of ${g.tgt}`, touched: [{ kind: 'goal', id: g.id, title: g.t }] };
    },
  },
  {
    name: 'add_milestones',
    verify: (a) => (exists(a.kind, a.id) ? null : missing(a.kind, a.id)),
    preview: (a) => a.milestones.map((m: Args) => ({ kind: a.kind === 'project' ? 'Phase' : 'Milestone', verb: 'Add', text: m.title.trim(), detail: join(m.date && fmtDate(m.date), `on ${titleOfKind(a.kind, a.id) ?? a.id}`) })),
    run: (a) => {
      const add = milestones(a.milestones) ?? [];
      if (a.kind === 'goal') {
        const g = getGoals().find((x) => x.id === a.id)!;
        saveGoal({ ...g, ms: [...(g.ms ?? []), ...add] });
      } else {
        const p = getProject(a.id)!;
        saveProject({ ...p, ms: [...(p.ms ?? []), ...add] });
      }
      const title = titleOfKind(a.kind, a.id) ?? a.id;
      return { ok: true, summary: `Added ${plural(add.length, a.kind === 'project' ? 'phase' : 'milestone')} to "${title}"`, touched: [{ kind: a.kind, id: a.id, title }] };
    },
  },
  {
    name: 'link_to_project',
    verify: (a, ctx) => {
      const e = checkProject(a.project, ctx, 'project');
      if (e) return e;
      for (const it of a.items) if (!exists(it.kind, it.id)) return missing(it.kind, it.id);
      return null;
    },
    preview: (a) => a.items.map((it: Args) => ({ kind: 'Link', verb: 'Link', text: titleOfKind(it.kind, it.id) ?? it.id, detail: `${it.kind} → ${getProject(a.project)?.n ?? `new project ${a.project}`}` })),
    run: (a, ctx) => {
      const pid = resolveProject(a.project, ctx);
      if (!pid) return { ok: false, summary: 'Project not found', error: `No project "${a.project}".` };
      for (const it of a.items as Args[]) linkItem(pid, it.kind, it.id);
      return { ok: true, summary: `Put ${plural(a.items.length, 'item')} in "${getProject(pid)?.n}"`, touched: [{ kind: 'project', id: pid, title: getProject(pid)?.n ?? '' }] };
    },
  },
  {
    name: 'unlink_from_project',
    verify: (a) => {
      for (const it of a.items) {
        if (!exists(it.kind, it.id)) return missing(it.kind, it.id);
        if (!projectOf(it.kind, it.id)) return `${it.kind} "${titleOfKind(it.kind, it.id)}" is not in a project.`;
      }
      return null;
    },
    preview: (a) => a.items.map((it: Args) => ({ kind: 'Link', verb: 'Unlink', text: titleOfKind(it.kind, it.id) ?? it.id, detail: `out of ${projectOf(it.kind, it.id)?.n ?? 'its project'}` })),
    run: (a) => {
      for (const it of a.items as Args[]) unlinkItem(it.kind, it.id);
      return { ok: true, summary: `Took ${plural(a.items.length, 'item')} out of their project` };
    },
  },
  {
    name: 'link_to_goal',
    verify: (a, ctx) => {
      const e = checkGoal(a.goal, ctx, 'goal');
      if (e) return e;
      for (const it of a.items) if (!exists(it.kind, it.id)) return missing(it.kind, it.id);
      return null;
    },
    preview: (a) => a.items.map((it: Args) => ({ kind: 'Link', verb: 'Link', text: titleOfKind(it.kind, it.id) ?? it.id, detail: `${it.kind} → goal ${getGoals().find((g) => g.id === a.goal)?.t ?? `new goal ${a.goal}`}` })),
    run: (a, ctx) => {
      const gid = resolveGoal(a.goal, ctx);
      if (!gid) return { ok: false, summary: 'Goal not found', error: `No goal "${a.goal}".` };
      for (const it of a.items as Args[]) linkToGoal(gid, it.kind, it.id);
      const title = getGoals().find((g) => g.id === gid)?.t ?? '';
      return { ok: true, summary: `Put ${plural(a.items.length, 'item')} under "${title}"`, touched: [{ kind: 'goal', id: gid, title }] };
    },
  },
  {
    name: 'unlink_from_goal',
    verify: (a) => {
      for (const it of a.items) {
        if (!exists(it.kind, it.id)) return missing(it.kind, it.id);
        if (!goalOf(it.kind, it.id)) return `${it.kind} "${titleOfKind(it.kind, it.id)}" is not under a goal.`;
      }
      return null;
    },
    preview: (a) => a.items.map((it: Args) => ({ kind: 'Link', verb: 'Unlink', text: titleOfKind(it.kind, it.id) ?? it.id, detail: `out of ${goalOf(it.kind, it.id)?.t ?? 'its goal'}` })),
    run: (a) => {
      for (const it of a.items as Args[]) unlinkFromGoal(it.kind, it.id);
      return { ok: true, summary: `Took ${plural(a.items.length, 'item')} out from under their goal` };
    },
  },
  {
    name: 'rename_list',
    verify: (a) => {
      if (!listById(a.list)) return `No task list "${a.list}". Lists: ${getLists().map((l) => l.n).join(', ')}.`;
      if (!a.name.trim()) return 'name is empty.';
      if (getLists().some((l) => l.n.toLowerCase() === a.name.trim().toLowerCase() && l.id !== listById(a.list)!.id)) return `A list named "${a.name}" already exists.`;
      return null;
    },
    preview: (a) => [{ kind: 'List', verb: 'Rename', text: listById(a.list)?.n ?? a.list, detail: `to ${a.name.trim()}` }],
    run: (a) => {
      const l = listById(a.list);
      if (!l) return { ok: false, summary: 'List not found', error: `No list "${a.list}".` };
      renameList(l.id, a.name);
      return { ok: true, summary: `Renamed list "${l.n}" to "${a.name.trim()}"` };
    },
  },
  {
    name: 'delete_list',
    verify: (a) => {
      const l = listById(a.list);
      if (!l) return `No task list "${a.list}". Lists: ${getLists().map((x) => x.n).join(', ')}.`;
      if (getLists()[0]?.id === l.id) return `"${l.n}" is the main list and can't be deleted.`;
      return null;
    },
    preview: (a) => {
      const l = listById(a.list);
      const n = l ? getTasks().filter((t) => (t.list ?? 'inbox') === l.id).length : 0;
      return [{ kind: 'List', verb: 'Delete', text: l?.n ?? a.list, detail: n ? `${plural(n, 'task')} move to ${getLists()[0]?.n}` : undefined }];
    },
    run: (a) => {
      const l = listById(a.list);
      if (!l || !deleteList(l.id)) return { ok: false, summary: 'List not deleted', error: 'That list could not be deleted.' };
      return { ok: true, summary: `Deleted list "${l.n}"` };
    },
  },
  {
    name: 'edit_subtasks',
    verify: (a) => {
      const t = getTask(a.task_id);
      if (!t) return missing('task', a.task_id);
      const n = (t.sub ?? []).length;
      const all = [...(a.rename ?? []).map((r: Args) => r.index), ...(a.tick ?? []), ...(a.untick ?? []), ...(a.remove ?? [])];
      if (!all.length) return 'Nothing to change: give rename, tick, untick or remove.';
      const bad = all.find((i: number) => i >= n);
      if (bad !== undefined) return `Subtask ${bad} doesn't exist (the task has ${plural(n, 'subtask')}, index from 0). Read the task with read_item first.`;
      return null;
    },
    preview: (a) => {
      const t = getTask(a.task_id);
      const sub = t?.sub ?? [];
      const on = `on ${t?.t ?? a.task_id}`;
      return [
        ...(a.rename ?? []).map((r: Args) => ({ kind: 'Subtask' as const, verb: 'Rename' as const, text: sub[r.index]?.t ?? `step ${r.index}`, detail: join(`to ${r.title.trim()}`, on) })),
        ...(a.tick ?? []).map((i: number) => ({ kind: 'Subtask' as const, verb: 'Tick' as const, text: sub[i]?.t ?? `step ${i}`, detail: on })),
        ...(a.untick ?? []).map((i: number) => ({ kind: 'Subtask' as const, verb: 'Untick' as const, text: sub[i]?.t ?? `step ${i}`, detail: on })),
        ...(a.remove ?? []).map((i: number) => ({ kind: 'Subtask' as const, verb: 'Remove' as const, text: sub[i]?.t ?? `step ${i}`, detail: on })),
      ];
    },
    run: (a) => {
      const t = getTask(a.task_id);
      if (!t) return { ok: false, summary: 'Task not found', error: missing('task', a.task_id) };
      for (const r of a.rename ?? []) renameSubtask(t.id, r.index, r.title);
      const tick = new Set<number>(a.tick ?? []);
      const untick = new Set<number>(a.untick ?? []);
      const cur = getTask(t.id)!;
      if (tick.size || untick.size) saveTask({ ...cur, sub: (cur.sub ?? []).map((x, i) => (tick.has(i) ? { ...x, d: 1 as const } : untick.has(i) ? { ...x, d: 0 as const } : x)) });
      /* Highest index first, so removing one never shifts the next. */
      for (const i of [...new Set<number>(a.remove ?? [])].sort((x, y) => y - x)) deleteSubtask(t.id, i);
      return { ok: true, summary: `Updated subtasks on "${t.t}"`, touched: [{ kind: 'task', id: t.id, title: t.t }] };
    },
  },
  {
    name: 'mark_attendance',
    verify: (a) => {
      const e = getEvent(a.event_id);
      if (!e) return missing('event', a.event_id);
      if (!occursOn(e, a.date)) return `"${e.t}" doesn't happen on ${a.date}.`;
      return null;
    },
    preview: (a) => [{ kind: 'Attendance', verb: 'Mark', text: getEvent(a.event_id)?.t ?? a.event_id, detail: join(fmtDate(a.date), a.attended === 'clear' ? 'clear answer' : a.attended === 'yes' ? 'went' : "didn't go") }],
    run: (a) => {
      const e = getEvent(a.event_id);
      if (!e) return { ok: false, summary: 'Event not found', error: missing('event', a.event_id) };
      setAttendance(e.id!, a.date, a.attended === 'clear' ? null : a.attended);
      return { ok: true, summary: `Marked "${e.t}" on ${a.date}: ${a.attended}`, touched: [{ kind: 'event', id: e.id!, title: e.t }] };
    },
  },
  {
    name: 'move_one_day',
    verify: (a) => {
      const e = getEvent(a.event_id);
      if (!e) return missing('event', a.event_id);
      if (!e.rep) return `"${e.t}" doesn't repeat. Use reschedule instead.`;
      if (!occursOn(e, a.date)) return `"${e.t}" doesn't happen on ${a.date}.`;
      return null;
    },
    preview: (a) => [{ kind: 'Event', verb: 'Move', text: getEvent(a.event_id)?.t ?? a.event_id, detail: join(`only ${fmtDate(a.date)}`, `to ${fmtDate(a.to_date)}`, a.to_time && fmtTime(a.to_time)) }],
    run: (a) => {
      const e = getEvent(a.event_id);
      if (!e) return { ok: false, summary: 'Event not found', error: missing('event', a.event_id) };
      skipOccurrence(e.id!, a.date);
      const moved = rescheduleOccurrence(e.id!, a.to_date, a.to_time ?? '');
      return moved ? { ok: true, summary: `Moved "${e.t}" on ${a.date} to ${a.to_date}`, touched: [{ kind: 'event', id: moved.id!, title: moved.t }] } : { ok: false, summary: 'Not moved', error: 'That day could not be moved.' };
    },
  },
  {
    name: 'set_project_done',
    verify: (a) => (getProject(a.id) ? null : missing('project', a.id)),
    preview: (a) => [{ kind: 'Project', verb: a.done === false ? 'Reopen' : 'Complete', text: getProject(a.id)?.n ?? a.id }],
    run: (a) => {
      const p = getProject(a.id);
      if (!p) return { ok: false, summary: 'Project not found', error: missing('project', a.id) };
      setProjectDone(p.id, a.done !== false);
      return { ok: true, summary: `${a.done === false ? 'Reopened' : 'Finished'} project "${p.n}"`, touched: [{ kind: 'project', id: p.id, title: p.n }] };
    },
  },
  {
    name: 'pin_project',
    verify: (a) => (!getProject(a.id) ? missing('project', a.id) : getPinnedProjectId() === a.id ? `"${getProject(a.id)!.n}" is already pinned.` : null),
    preview: (a) => [{ kind: 'Project', verb: 'Pin', text: getProject(a.id)?.n ?? a.id }],
    /* S7: the pin is a device preference (src/projects.ts), so the server
       only decides; the browser applies this step. */
    run: (a) => {
      const p = getProject(a.id);
      if (!p) return { ok: false, summary: 'Project not found', error: missing('project', a.id) };
      return { ok: true, summary: `Pinned project "${p.n}" (on this device)`, touched: [{ kind: 'project', id: p.id, title: p.n }], device: { act: 'pin', id: String(p.id) } };
    },
  },
  {
    name: 'set_phase',
    verify: (a) => {
      const p = getProject(a.project);
      if (!p) return missing('project', a.project);
      if (!exists(a.kind, a.id)) return missing(a.kind, a.id);
      if (!(p.links ?? []).some((l) => l.k === a.kind && l.id === a.id)) return `That ${a.kind} isn't in "${p.n}". Put it in with link_to_project first.`;
      if (a.phase && !(p.ms ?? []).some((m) => m.id === a.phase)) return `No phase "${a.phase}" on "${p.n}". Read the project for its phase ids.`;
      return null;
    },
    preview: (a) => {
      const p = getProject(a.project);
      const ph = (p?.ms ?? []).find((m) => m.id === a.phase);
      return [{ kind: 'Phase', verb: 'Link', text: titleOfKind(a.kind, a.id) ?? a.id, detail: ph ? `→ ${ph.t}` : 'no phase' }];
    },
    run: (a) => {
      setLinkMilestone(a.project, a.kind, a.id, a.phase || null);
      const p = getProject(a.project)!;
      return { ok: true, summary: `Set the phase for ${a.kind} "${titleOfKind(a.kind, a.id)}"`, touched: [{ kind: 'project', id: p.id, title: p.n }] };
    },
  },
  {
    name: 'list_chats',
    run: (a) => {
      const q = String(a.query ?? '').trim().toLowerCase();
      const rows = getThreads()
        .filter((t) => !q || t.title.toLowerCase().includes(q))
        .map((t) => ({ id: t.id, title: t.title, where: t.from ?? 'Chat', last_used: ymd(new Date(t.updatedAt)), messages: t.messages.length, this_chat: t.id === getCurrentThreadId() || undefined }));
      const n = a.limit ?? 30;
      return { ok: true, summary: `Listed ${plural(Math.min(n, rows.length), 'chat')}`, data: { chats: rows.slice(0, n), more: Math.max(0, rows.length - n) } };
    },
  },
  {
    name: 'read_chat',
    verify: (a) => (getThread(a.id) ? null : noChat(a.id)),
    run: (a) => {
      const t = getThread(a.id)!;
      const msgs = t.messages.slice(-(a.last ?? 20)).map((m) => ({ who: m.role === 'you' ? 'person' : 'eumae', text: m.text.length > 1500 ? m.text.slice(0, 1500) + '…' : m.text }));
      return { ok: true, summary: `Read chat "${t.title}"`, data: { id: t.id, title: t.title, where: t.from ?? 'Chat', messages: msgs } };
    },
  },
  {
    name: 'rename_chat',
    verify: (a) => (!getThread(a.id) ? noChat(a.id) : !a.title.trim() ? 'title is empty.' : null),
    preview: (a) => [{ kind: 'Chat', verb: 'Rename', text: chatTitle(a.id) ?? a.id, detail: `to ${a.title.trim()}` }],
    run: (a) => {
      const t = getThread(a.id);
      if (!t) return { ok: false, summary: 'Chat not found', error: noChat(a.id) };
      saveThread({ ...t, title: a.title.trim().slice(0, 80), updatedAt: t.updatedAt });
      threadsChanged();
      return { ok: true, summary: `Renamed chat "${t.title}" to "${a.title.trim()}"` };
    },
  },
  {
    name: 'delete_chats',
    verify: (a) => {
      for (const id of a.ids) {
        if (!getThread(id)) return noChat(id);
        if (busyChat(id)) return `"${chatTitle(id)}" is open right now (this chat or an office chat), so it can't be deleted from here. Tell the person to delete it from its ⋯ menu.`;
      }
      return null;
    },
    preview: (a) => a.ids.map((id: string) => ({ kind: 'Chat', verb: 'Delete', text: chatTitle(id) ?? id })),
    run: (a) => {
      let n = 0;
      for (const id of a.ids as string[]) {
        if (!getThread(id) || busyChat(id)) continue;
        deleteThread(id);
        n++;
      }
      threadsChanged();
      return { ok: true, summary: `Deleted ${plural(n, 'chat')}` };
    },
  },
  {
    name: 'download_chat',
    verify: (a) => (getThread(a.id) ? null : noChat(a.id)),
    /* S7: a download is a device act. The server checks the chat exists (for
       the person asking) and the browser's loop turns this step into the
       actual file, so the step carries `device: { act: 'download', id }`. */
    run: (a) => ({ ok: true, summary: `Downloaded chat "${chatTitle(a.id)}" (on this device)`, device: { act: 'download', id: String(a.id) } }),
  },
  {
    name: 'list_files',
    run: (a) => {
      const q = String(a.query ?? '').trim().toLowerCase();
      const fol = a.folder ? folderIn(a.folder) ?? a.folder : '';
      const favs = getFavs();
      const rows = getFiles()
        .filter((f) => (!q || f.t.toLowerCase().includes(q)) && (!fol || folderOf(f) === fol) && (!a.kind || f.k === a.kind) && (!a.favorites || favs.includes(f.id)))
        .map(fileRow);
      return {
        ok: true,
        summary: `Listed ${plural(rows.length, 'file')}`,
        data: { files: rows.slice(0, 100), more: Math.max(0, rows.length - 100), folders: allFolders().map((f) => ({ name: f, yours: getFolders().includes(f) || undefined })), trash: getTrash().map((t, i) => ({ index: i, title: t.t, kind: t.k })) },
      };
    },
  },
  {
    name: 'read_file',
    verify: (a) => (fileById(a.id) ? null : noFile(a.id)),
    run: (a) => {
      const f = fileById(a.id)!;
      const body = f.b.length > 6000 ? f.b.slice(0, 6000) + '…' : f.b;
      return { ok: true, summary: `Read file "${f.t}"`, data: { ...fileRow(f), body, versions: (f.hist ?? []).map((h) => ({ version: h.v, saved: ymd(new Date(h.at)) })) } };
    },
  },
  {
    name: 'create_files',
    verify: (a) => {
      for (const f of a.files) {
        if (!f.title.trim()) return 'A file needs a title.';
        if (f.folder && !movableFolders().some((x) => x.toLowerCase() === f.folder.trim().toLowerCase())) return `No folder "${f.folder}" to put files in. Folders: ${movableFolders().join(', ')}. Make it with create_folders first.`;
      }
      return null;
    },
    preview: (a) => a.files.map((f: Args) => ({ kind: 'File' as const, verb: 'Create' as const, text: f.title.trim(), detail: join(f.kind, f.folder && `in ${folderIn(f.folder) ?? f.folder}`, f.status === 'live' ? 'live' : 'draft') })),
    run: (a) => {
      for (const f of a.files as Args[]) {
        const made = addFile(f.title, f.kind, f.folder ? folderIn(f.folder) : undefined);
        if (f.body) setBody(made.id, made.t, f.body);
        if (f.status === 'live') setStatus(made.id, 'live');
      }
      return { ok: true, summary: `Made ${plural(a.files.length, 'file')}` };
    },
  },
  {
    name: 'rename_file',
    verify: (a) => (!fileById(a.id) ? noFile(a.id) : !a.title.trim() ? 'title is empty.' : null),
    preview: (a) => [{ kind: 'File', verb: 'Rename', text: fileById(a.id)?.t ?? a.id, detail: `to ${a.title.trim()}` }],
    run: (a) => {
      const f = fileById(a.id);
      return f && renameFile(f.id, a.title) ? { ok: true, summary: `Renamed file "${f.t}" to "${a.title.trim()}"` } : { ok: false, summary: 'Not renamed', error: noFile(a.id) };
    },
  },
  {
    name: 'edit_file',
    verify: (a) => (fileById(a.id) ? null : noFile(a.id)),
    preview: (a) => {
      const f = fileById(a.id);
      return [{ kind: 'File', verb: 'Edit', text: f?.t ?? a.id, detail: join(f && `saves v${f.v + 1}`, a.title?.trim() && `renamed ${a.title.trim()}`) }];
    },
    run: (a) => {
      const f = fileById(a.id);
      const n = f && saveEdit(f.id, a.title ?? f.t, a.body);
      return n ? { ok: true, summary: `Saved "${n.t}" as v${n.v}` } : { ok: false, summary: 'Not saved', error: noFile(a.id) };
    },
  },
  {
    name: 'duplicate_files',
    verify: fileVerify,
    preview: fileLines('Duplicate'),
    run: (a) => {
      for (const id of a.ids) duplicateFile(id);
      return { ok: true, summary: `Copied ${plural(a.ids.length, 'file')}` };
    },
  },
  {
    name: 'favorite_files',
    verify: fileVerify,
    preview: (a) => fileLines(a.on === false ? 'Unfavorite' : 'Favorite')(a),
    run: (a) => {
      const on = a.on !== false;
      for (const id of a.ids) if (getFavs().includes(id) !== on) toggleFav(id);
      return { ok: true, summary: `${on ? 'Favorited' : 'Unfavorited'} ${plural(a.ids.length, 'file')}` };
    },
  },
  {
    name: 'set_file_status',
    verify: fileVerify,
    preview: (a) => fileLines('Set', a.status)(a),
    run: (a) => {
      for (const id of a.ids) setStatus(id, a.status);
      return { ok: true, summary: `Set ${plural(a.ids.length, 'file')} to ${a.status}` };
    },
  },
  {
    name: 'restore_version',
    verify: (a) => {
      const f = fileById(a.id);
      if (!f) return noFile(a.id);
      if (!(f.hist ?? []).some((h) => h.v === a.version)) return `"${f.t}" has no saved v${a.version}. Versions: ${(f.hist ?? []).map((h) => h.v).join(', ') || 'none'}.`;
      return null;
    },
    preview: (a) => [{ kind: 'Version', verb: 'Restore', text: fileById(a.id)?.t ?? a.id, detail: `v${a.version}` }],
    run: (a) => {
      const n = restoreVersion(a.id, a.version);
      return n ? { ok: true, summary: `Restored v${a.version} of "${n.t}"` } : { ok: false, summary: 'Not restored', error: 'That version could not be restored.' };
    },
  },
  {
    name: 'move_files',
    verify: (a) => fileVerify(a) ?? (a.folder && !movableFolders().some((x) => x.toLowerCase() === a.folder.trim().toLowerCase()) ? `Can't move files into "${a.folder}". Folders: ${movableFolders().join(', ')}.` : null),
    preview: (a) => fileLines('Move', a.folder ? `to ${folderIn(a.folder) ?? a.folder}` : 'to its kind folder')(a),
    run: (a) => {
      const to = a.folder ? folderIn(a.folder)! : '';
      for (const id of a.ids) moveFile(id, to);
      return { ok: true, summary: `Moved ${plural(a.ids.length, 'file')}${to ? ` to ${to}` : ''}` };
    },
  },
  {
    name: 'trash_files',
    verify: fileVerify,
    preview: fileLines('Delete', 'to trash'),
    run: (a) => {
      for (const id of a.ids) trashFile(id);
      return { ok: true, summary: `Moved ${plural(a.ids.length, 'file')} to the trash` };
    },
  },
  {
    name: 'restore_from_trash',
    verify: (a) => {
      const n = getTrash().length;
      const bad = a.indexes.find((i: number) => i >= n);
      return bad !== undefined ? `Nothing at trash index ${bad} (the trash has ${plural(n, 'file')}). Check list_files.` : null;
    },
    preview: (a) => a.indexes.map((i: number) => ({ kind: 'File' as const, verb: 'Restore' as const, text: getTrash()[i]?.t ?? `trash ${i}`, detail: 'as a draft' })),
    run: (a) => {
      /* Highest first, so one restore never shifts the next. */
      const order = [...new Set<number>(a.indexes)].sort((x, y) => y - x);
      for (const i of order) restoreTrash(i);
      return { ok: true, summary: `Restored ${plural(order.length, 'file')} from the trash` };
    },
  },
  {
    name: 'empty_trash',
    verify: () => (getTrash().length ? null : 'The trash is already empty.'),
    preview: () => [{ kind: 'Trash', verb: 'Empty', text: 'Library trash', detail: plural(getTrash().length, 'file') }],
    run: () => {
      const n = getTrash().length;
      emptyTrash();
      return { ok: true, summary: `Emptied the trash (${plural(n, 'file')})` };
    },
  },
  {
    name: 'create_folders',
    verify: (a) => {
      for (const n of a.names) {
        if (!n.trim()) return 'A folder needs a name.';
        if (folderIn(n)) return `A folder named "${folderIn(n)}" already exists.`;
      }
      return null;
    },
    preview: (a) => a.names.map((n: string) => ({ kind: 'Folder' as const, verb: 'Create' as const, text: n.trim() })),
    run: (a) => {
      for (const n of a.names) addFolder(n);
      return { ok: true, summary: `Made ${plural(a.names.length, 'folder')}` };
    },
  },
  {
    name: 'rename_folder',
    verify: (a) => {
      const f = folderIn(a.folder);
      if (!f) return `No folder "${a.folder}".`;
      if (BUILT_IN_FOLDERS.includes(f)) return `"${f}" is built in and can't be renamed.`;
      if (!a.name.trim()) return 'name is empty.';
      const clash = folderIn(a.name);
      if (clash && clash !== f) return `A folder named "${clash}" already exists.`;
      return null;
    },
    preview: (a) => [{ kind: 'Folder', verb: 'Rename', text: folderIn(a.folder) ?? a.folder, detail: `to ${a.name.trim()}` }],
    run: (a) => {
      const f = folderIn(a.folder)!;
      const r = renameFolder(f, a.name);
      return r === 'Folder renamed.' ? { ok: true, summary: `Renamed folder "${f}" to "${a.name.trim()}"` } : { ok: false, summary: 'Not renamed', error: r };
    },
  },
  {
    name: 'delete_folder',
    verify: (a) => {
      const f = folderIn(a.folder);
      if (!f) return `No folder "${a.folder}".`;
      if (BUILT_IN_FOLDERS.includes(f)) return `"${f}" is built in and can't be deleted.`;
      return null;
    },
    preview: (a) => {
      const f = folderIn(a.folder) ?? a.folder;
      const n = getFiles().filter((x) => x.fol8 === f).length;
      return [{ kind: 'Folder', verb: 'Delete', text: f, detail: n ? `${plural(n, 'file')} kept, back in their kind folders` : undefined }];
    },
    run: (a) => {
      const f = folderIn(a.folder)!;
      return deleteFolder(f) ? { ok: true, summary: `Deleted folder "${f}"` } : { ok: false, summary: 'Not deleted', error: 'That folder could not be deleted.' };
    },
  },
  {
    name: 'set_folder_view',
    verify: (a) => (!folderIn(a.folder) ? `No folder "${a.folder}".` : !a.view && !a.sort && !a.dir ? 'Nothing to change: give view, sort or dir.' : null),
    preview: (a) => [{ kind: 'Folder', verb: 'Set', text: folderIn(a.folder) ?? a.folder, detail: join(a.view && `${a.view} view`, a.sort && `sort by ${a.sort}`, a.dir && (a.dir === 'asc' ? 'A to Z / oldest first' : 'Z to A / newest first')) }],
    run: (a) => {
      const f = folderIn(a.folder)!;
      const was = folderPrefs(f);
      setFolderPrefs(f, { view: a.view ?? was.view, sort: a.sort ?? was.sort, dir: a.dir ?? was.dir });
      return { ok: true, summary: `Changed how "${f}" looks` };
    },
  },
  {
    name: 'delete_items',
    verify: (a) => {
      for (const it of a.items) {
        if (!exists(it.kind, it.id)) return missing(it.kind, it.id);
        if (it.kind === 'event' && getEvent(it.id)?.rep && !it.scope) return `"${getEvent(it.id)?.t}" repeats. Ask whether to delete just one day (scope "one" + date) or the whole series.`;
        if (it.scope === 'one' && !it.date) return 'scope "one" needs the date to remove.';
        if (it.scope && it.kind !== 'event') return 'scope is only for repeating events.';
      }
      return null;
    },
    preview: (a) => a.items.map((it: Args) => ({ kind: KIND_LABEL[it.kind as ItemKind], verb: it.scope === 'one' ? 'Skip' : 'Delete', text: titleOfKind(it.kind, it.id) ?? it.id, detail: it.scope === 'one' ? `only ${fmtDate(it.date)}` : it.scope === 'series' ? 'whole series' : undefined })),
    run: (a) => {
      let n = 0;
      for (const it of a.items as Args[]) {
        if (!exists(it.kind, it.id)) continue;
        if (it.kind === 'task') deleteTask(it.id);
        else if (it.kind === 'event') {
          if (it.scope === 'one') skipOccurrence(it.id, it.date);
          else {
            const e = getEvent(it.id)!;
            deleteEvent(e);
          }
        } else if (it.kind === 'goal') deleteGoal(it.id);
        else if (it.kind === 'project') deleteProject(it.id);
        else deleteNote(it.id);
        if (it.kind !== 'project' && !(it.kind === 'event' && it.scope === 'one')) unlinkItem(it.kind, it.id);
        n++;
      }
      return { ok: true, summary: `Deleted ${plural(n, 'item')}` };
    },
  },
];
/* ───────────────────────── the registry ───────────────────────── */

/** A runner entry: the catalog names it; it carries what the actions do. */
type ActionImpl = Pick<Action, 'name' | 'verify' | 'preview' | 'run'>;

const IMPL_BY_NAME = new Map(IMPLS.map((a) => [a.name, a]));

/** Catalog entry + runner, paired by name. Throws at load if a pair is
 *  missing: a tool the model is offered with nothing behind it is worse than
 *  a broken build, which checks/eumae.mjs catches first (registry-pairs). */
export const REGISTRY: readonly Action[] = CATALOG.map((meta) => {
  const impl = IMPL_BY_NAME.get(meta.name);
  if (!impl) throw new Error(`No runner for tool ${meta.name}`);
  return { ...meta, ...impl };
});

const BY_NAME = new Map(REGISTRY.map((a) => [a.name, a]));
export function getAction(name: string): Action | undefined {
  return BY_NAME.get(name);
}
