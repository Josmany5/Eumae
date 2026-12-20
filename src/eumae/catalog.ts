/* Eumae's tool catalog: the words of every action Eumae can take — its name, its
 *  risk, the description the model reads, the form it fills in, and the refs it
 *  declares. What an action DOES lives in registry.ts (verify, preview, run),
 *  paired by name.
 *
 *  This is the one file from src/ the server builds Eumae's tool list out of
 *  (api/ai.ts), so it imports nothing but ./schema: no stores, no browser, no
 *  React. checks/server.mjs fails if any other src file enters that graph, and
 *  this is where that boundary is drawn.
 *
 *  Rules this file keeps (each one is a bug Wove had):
 *  - Every create takes a LIST, even for one item. There is no singular
 *    create, so a model can never pick "create task" and cram three tasks
 *    into one title.
 *  - Tasks and events are told apart in the descriptions the model reads:
 *    a task is something you FINISH (its time is a deadline); an event is
 *    something that HAPPENS at a time (meeting, class, appointment).
 *  - Fields are Eumae's own (priority word, deadline time, repeat, list,
 *    subtasks with a done check, goal measure and pace, project links), and
 *    each is checked to the bottom of every list by schema.ts.
 *  - Ids must exist. A write naming an id that isn't there is refused before
 *    it reaches the plan card, with a sentence telling Eumae how to find it.
 *  - Reads run at once. Writes never run when the model calls them: the
 *    dispatcher stages them on the plan card, and they run on Approve. */

import { toGemini, type ObjectParam, type Param } from './schema.js';

export type Risk = 'read' | 'write' | 'danger';
export type ItemKind = 'task' | 'event' | 'goal' | 'project' | 'note';
export const ITEM_KINDS: readonly ItemKind[] = ['task', 'event', 'goal', 'project', 'note'];

/** The item kinds a project or goal can hold (no projects inside projects).
 *  Plain strings, not the store's type: the store's LinkKind is wider. */
export const LINKABLE: readonly string[] = ['task', 'event', 'goal', 'note'];

/* The literal sets the forms advertise as enums. They are spelled out here, not
 * imported from the stores: this file must stay importable on the server. The
 * stores' own types have the same members, so values pass between them as they
 * are. `EVENT_IMPORTANCE` is owned here and re-exported by events.ts, so the
 * list the model reads and the list the picker shows are one list. */
export type TaskPriority = 'none' | 'important' | 'urgent' | 'critical';
export type EventType = 'meeting' | 'appointment' | 'class' | 'other';
export type GoalStatus = 'not-started' | 'in-progress' | 'completed' | 'let-go';
export type GoalLinkKind = 'task' | 'event' | 'note';
export type EventImportance = 'must' | 'should' | 'optional';
export const EVENT_IMPORTANCE: EventImportance[] = ['must', 'should', 'optional'];
export type LibKind = 'DOC' | 'PDF' | 'IMG' | 'WEB' | 'WIDGET' | 'GAME' | 'LINK' | 'ROUTINE' | 'COURSE' | 'DIGEST';
export const LIB_KINDS: LibKind[] = ['DOC', 'PDF', 'IMG', 'WEB', 'WIDGET', 'GAME', 'LINK', 'ROUTINE', 'COURSE', 'DIGEST'];

/** One line on the plan card: what kind of thing, what happens to it. */
export interface PlanLine {
  kind: 'Task' | 'Event' | 'Goal' | 'Project' | 'Note' | 'List' | 'Subtask' | 'Checklist line' | 'Milestone' | 'Phase' | 'Link' | 'Chat' | 'Attendance' | 'File' | 'Folder' | 'Trash' | 'Version' | 'Skin';
  verb: 'Create' | 'Edit' | 'Complete' | 'Reopen' | 'Tick' | 'Untick' | 'Remove' | 'Move' | 'Add' | 'Log' | 'Link' | 'Unlink' | 'Delete' | 'Skip' | 'Rename' | 'Mark' | 'Pin' | 'Duplicate' | 'Restore' | 'Empty' | 'Favorite' | 'Unfavorite' | 'Set';
  text: string;
  detail?: string;
  /** What Eumae filled in herself, in plain words ("due date, 30 min"). */
  guess?: string;
}

export interface Opened {
  k: 'task' | 'event' | 'goal';
  id: string;
}

export interface Result {
  ok: boolean;
  /** One sentence, for Eumae and for the receipt. */
  summary: string;
  data?: unknown;
  error?: string;
  /** Items this action made or changed, so the receipt can open them. */
  touched?: { kind: ItemKind; id: string; title: string }[];
  /** A UI action asked for (open_item). */
  open?: Opened;
}

/** What a plan carries between its steps: refs a create_projects step named,
 *  so a later step in the same plan can put things in that project. */
export interface RunCtx {
  refs: Map<string, string>;
}

/** What staging knows: refs declared by earlier steps of the plan being
 *  built, so `project: "p1"` passes the check before p1 exists. */
export interface StageCtx {
  refs: Set<string>;
}

/** What the model reads and the dispatcher checks a call against — the part
 *  that stands on its own without the stores (api/ai.ts screens every call
 *  with it before relaying the call to the app). */
export interface ToolMeta {
  name: string;
  risk: Risk;
  description: string;
  params: ObjectParam;
  /** Refs this step declares (create_projects, create_goals). */
  declares?: (args: Args) => string[];
}

/** A tool in full: its catalog entry plus what only the app can do with it. */
export interface Action extends ToolMeta {
  /** Checks a form can't express: ids exist, an event has a time, end after start. */
  verify?: (args: Args, ctx: StageCtx) => string | null;
  /** Writes: how the call reads on the plan card. */
  preview?: (args: Args) => PlanLine[];
  run: (args: Args, ctx: RunCtx) => Result;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Args = Record<string, any>;

/* ───────────────────────── shared pieces ───────────────────────── */
const s = (description: string, extra: Partial<Extract<Param, { type: 'string' }>> = {}): Param => ({ type: 'string', description, ...extra });

const date = (description: string): Param => ({ type: 'string', format: 'date', description });

const time = (description: string): Param => ({ type: 'string', format: 'time', description });

const num = (description: string, extra: Partial<Extract<Param, { type: 'number' }>> = {}): Param => ({ type: 'number', description, ...extra });

const bool = (description: string): Param => ({ type: 'boolean', description });

const list = (description: string, items: Param, extra: { minItems?: number; maxItems?: number } = {}): Param => ({ type: 'array', description, items, ...extra });

const obj = (properties: Record<string, Param>, required: string[] = [], description?: string): ObjectParam => ({ type: 'object', properties, required, description });

const PRIORITIES: readonly TaskPriority[] = ['none', 'important', 'urgent', 'critical'];

const EVENT_TYPES: readonly EventType[] = ['meeting', 'appointment', 'class', 'other'];

const GOAL_STATUSES: readonly GoalStatus[] = ['not-started', 'in-progress', 'completed', 'let-go'];

const REPEATS = ['none', 'daily', 'weekly', 'monthly'] as const;

const projectField = s('Project to put it in: an existing project id, or the ref of a project created earlier in this same plan (e.g. "p1").');

const goalField = s('Goal it serves: an existing goal id, or the ref of a goal created earlier in this same plan (e.g. "g1"). A goal owns its own tasks, events and notes, separate from projects.');

export const GOAL_KINDS: readonly GoalLinkKind[] = ['task', 'event', 'note'];

const milestoneItem = obj({ title: s('Milestone name.', { max: 120 }), date: date('Milestone date, or leave out.') }, ['title']);

export const reads: ToolMeta[] = [
  {
    name: 'get_overview',
    risk: 'read',
    description:
      'Snapshot of the person\'s day and work: today\'s and tomorrow\'s events and tasks, overdue tasks, active goals, projects, and task lists, each with ids. Call this first when you need context.',
    params: obj({}),
  },
  {
    name: 'search_items',
    risk: 'read',
    description: 'Find tasks, events, goals, projects and notes by words in their title (notes: also their text). Returns up to 25 matches with ids.',
    params: obj(
      {
        query: s('Words to look for.', { max: 200 }),
        kinds: list('Limit to these kinds. Leave out for all.', s('Item kind.', { enum: ITEM_KINDS })),
      },
      ['query'],
    ),
  },
  {
    name: 'list_items',
    risk: 'read',
    description: 'List items of one kind, optionally by date range, status, project, or goal (the tasks, events or notes a goal owns). Returns up to 50 with ids.',
    params: obj(
      {
        kind: s('Which kind.', { enum: ITEM_KINDS }),
        from: date('Start of a date range (tasks: due date; events: occurrence date).'),
        to: date('End of the range, inclusive.'),
        status: s('Tasks: open, done or all (default open). Goals: active, done, let-go or all (default active).', { enum: ['open', 'done', 'active', 'let-go', 'all'] }),
        project: s('Only items in this project id.'),
        goal: s('Only tasks, events or notes under this goal id.'),
      },
      ['kind'],
    ),
  },
  {
    name: 'read_item',
    risk: 'read',
    description: 'Read one item in full by kind and id: every field, subtasks, a task\'s checklist, milestones, its project and goal, what a project or goal holds, and for notes the text.',
    params: obj({ kind: s('Item kind.', { enum: ITEM_KINDS }), id: s('The item id.') }, ['kind', 'id']),
  },
  {
    name: 'find_free_time',
    risk: 'read',
    description: 'Open time slots on a day that fit a length, between a start and end hour (default 08:00 to 20:00), around timed events and timed tasks.',
    params: obj(
      {
        date: date('The day to look at.'),
        minutes: num('How long the slot must be.', { min: 5, max: 720, integer: true }),
        from: time('Earliest start, default 08:00.'),
        to: time('Latest end, default 20:00.'),
      },
      ['date', 'minutes'],
    ),
  },
  {
    name: 'open_item',
    risk: 'read',
    description: 'Show a task, event or goal to the person in its office tab, e.g. right after making it or when they ask to see it.',
    params: obj({ kind: s('Item kind.', { enum: ['task', 'event', 'goal'] }), id: s('The item id.') }, ['kind', 'id']),
  },
];

/* ───────────────────────── creates ───────────────────────── */
/* Honesty (2B, his call Oct 19): every detail Eumae filled in herself is named,
   and Eumae SAYS it in her reply (guess.ts checks her too; no card label, his call 9:47 PM). */
const guessedField = list(
  "Names of the fields YOU filled in that the person did not say (e.g. [\"due\", \"estimate\", \"priority\"]). Leave out when every detail came from them.",
  s('A field name from this object.', { max: 30 }),
  { maxItems: 20 },
);

const taskFields: Record<string, Param> = {
  title: s('One task, in the person\'s words. Never several tasks in one title.', { max: 200 }),
  due: date('Due date. Leave out when none was given; never invent one.'),
  time: time('Deadline time on the due date (needs due). A thing that HAPPENS at a time is an event, not a task.'),
  estimate: num('Estimated minutes.', { min: 1, max: 1440, integer: true }),
  priority: s('Priority word.', { enum: PRIORITIES }),
  list: s('Task list name or id from get_overview task_lists. Default Inbox.'),
  repeat: s('Repeat.', { enum: REPEATS }),
  repeat_days: list('Weekly repeat only: days 0-6 (0 = Sunday).', num('Weekday.', { min: 0, max: 6, integer: true })),
  repeat_until: date('Last date it repeats.'),
  subtasks: list('Subtask titles, one per step.', s('Subtask.', { max: 200 }), { maxItems: 30 }),
  checklist: list('Checklist lines: plain tick-off lines with no dates, priority or owner (packing list, things to bring). Use this, not subtasks, when they ask for a checklist.', s('Checklist line.', { max: 200 }), { maxItems: 50 }),
  project: projectField,
  goal: goalField,
  guessed: guessedField,
};

const eventFields: Record<string, Param> = {
  title: s('What happens.', { max: 200 }),
  date: date('The day it happens (first day, if it repeats).'),
  start: time('Start time. Required unless all_day.'),
  end: time('End time, after start.'),
  all_day: bool('True for an all-day event with no time.'),
  location: s('Where.', { max: 200 }),
  type: s('Kind of event.', { enum: EVENT_TYPES }),
  importance: s('How much it matters: must (must go), should (default), optional. Only set it when they say so.', { enum: EVENT_IMPORTANCE }),
  repeat: s('Repeat.', { enum: REPEATS }),
  repeat_days: list('Weekly repeat only: days 0-6 (0 = Sunday).', num('Weekday.', { min: 0, max: 6, integer: true })),
  repeat_until: date('Last date it repeats.'),
  notes: s('Notes.', { max: 2000 }),
  project: projectField,
  goal: goalField,
  guessed: guessedField,
};

const goalFields: Record<string, Param> = {
  title: s('The aim, short.', { max: 200 }),
  why: s('Why it matters, one line.', { max: 500 }),
  target_date: date('When it should be reached.'),
  target: num('The number that means done (e.g. 3 clients, 2000 dollars).', { min: 0 }),
  unit: s('Unit for target, e.g. "clients", "$", "km".', { max: 30 }),
  current: num('Where they are now toward target.', { min: 0 }),
  pace: num('How many per pace_per, to warn early when behind.', { min: 0 }),
  pace_per: s('Pace period.', { enum: ['week', 'month'] }),
  milestones: list('Dated checkpoints on the way.', milestoneItem, { maxItems: 30 }),
  project: projectField,
  ref: s('Short ref for this plan, e.g. "g1", so other steps can put tasks, events or notes under this new goal with goal: "g1".', { max: 20 }),
  guessed: guessedField,
};

export const creates: ToolMeta[] = [
  {
    name: 'create_tasks',
    risk: 'write',
    description:
      'Make tasks: things the person will FINISH and tick off. One object per task — three to-dos are three objects, never one combined title. A meeting, class, appointment or anything that happens at a set time is an event (create_events), not a task. Use this list even for a single task.',
    params: obj({ tasks: list('One object per task.', obj(taskFields, ['title']), { minItems: 1, maxItems: 50 }) }, ['tasks']),
  },
  {
    name: 'create_events',
    risk: 'write',
    description:
      'Make calendar events: things that HAPPEN at a date and time (meetings, classes, appointments, trips, birthdays). One object per event. Something to finish by a deadline is a task, not an event. Use this list even for one event.',
    params: obj({ events: list('One object per event.', obj(eventFields, ['title', 'date']), { minItems: 1, maxItems: 50 }) }, ['events']),
  },
  {
    name: 'create_goals',
    risk: 'write',
    description:
      'Make goals: long efforts measured over weeks or months (land 3 clients, run a half marathon). Something doable in one sitting is a task. Give target + unit when the aim is a number. One object per goal.',
    params: obj({ goals: list('One object per goal.', obj(goalFields, ['title']), { minItems: 1, maxItems: 20 }) }, ['goals']),
    declares: (a) => a.goals.map((g: Args) => g.ref).filter(Boolean),
  },
  {
    name: 'create_projects',
    risk: 'write',
    description:
      'Make projects: containers that own tasks, events, goals and notes. Give each a short ref ("p1") so other steps in the same plan can put items in it with project: "p1".',
    params: obj(
      {
        projects: list(
          'One object per project.',
          obj({ ref: s('Short ref for this plan, e.g. "p1".', { max: 20 }), name: s('Project name.', { max: 120 }), description: s('One line.', { max: 300 }), due: date('Deadline.'), milestones: list('Checkpoints.', milestoneItem, { maxItems: 30 }) }, ['name']),
          { minItems: 1, maxItems: 10 },
        ),
      },
      ['projects'],
    ),
    declares: (a) => a.projects.map((p: Args) => p.ref).filter(Boolean),
  },
  {
    name: 'create_notes',
    risk: 'write',
    description: 'Make notes: information to keep, with no done-state. Body is plain text; blank lines start new paragraphs. One object per note.',
    params: obj({ notes: list('One object per note.', obj({ title: s('Title.', { max: 120 }), body: s('Text.', { max: 20000 }), project: projectField, goal: goalField }, ['title']), { minItems: 1, maxItems: 20 }) }, ['notes']),
  },
  {
    name: 'create_list',
    risk: 'write',
    description: 'Make a new task list (like Work or Errands). Tasks can then use it by name.',
    params: obj({ name: s('List name.', { max: 40 }) }, ['name']),
  },
];

const checkIdx = (d: string) => list(d, num('Line index from read_item checklist.', { min: 0, max: 99, integer: true }), { maxItems: 50 });

const taskChange = obj(
  {
    title: taskFields.title,
    due: date('New due date, or "" to clear.'),
    time: time('New deadline time, or "" to clear.'),
    estimate: num('Minutes, or 0 to clear.', { min: 0, max: 1440, integer: true }),
    priority: taskFields.priority,
    list: taskFields.list,
    repeat: taskFields.repeat,
    repeat_days: taskFields.repeat_days,
    repeat_until: date('Last repeat date, or "" to clear.'),
    checklist: list('Replace the whole checklist with these lines (all unticked). [] clears it.', s('Checklist line.', { max: 200 }), { maxItems: 50 }),
    checklist_add: list('Checklist lines to add at the end.', s('Checklist line.', { max: 200 }), { maxItems: 50 }),
    checklist_tick: checkIdx('Checklist line indexes to tick.'),
    checklist_untick: checkIdx('Checklist line indexes to untick.'),
    checklist_remove: checkIdx('Checklist line indexes to remove.'),
  },
  [],
  'Only the fields to change. Checklist lines are plain tick lines, separate from subtasks.',
);

const eventChange = obj(
  {
    title: eventFields.title,
    date: date('New date.'),
    start: time('New start time.'),
    end: time('New end time, or "" to clear.'),
    all_day: eventFields.all_day,
    location: s('Where, or "" to clear.', { max: 200 }),
    type: eventFields.type,
    importance: eventFields.importance,
    repeat: eventFields.repeat,
    repeat_days: eventFields.repeat_days,
    repeat_until: date('Last repeat date, or "" to clear.'),
    notes: s('Notes, or "" to clear.', { max: 2000 }),
  },
  [],
  'Only the fields to change.',
);

const goalChange = obj(
  {
    title: goalFields.title,
    why: goalFields.why,
    status: s('Goal status.', { enum: GOAL_STATUSES }),
    target_date: date('Target date, or "" to clear.'),
    target: goalFields.target,
    unit: goalFields.unit,
    current: goalFields.current,
    pace: goalFields.pace,
    pace_per: goalFields.pace_per,
  },
  [],
  'Only the fields to change.',
);

export const changes: ToolMeta[] = [
  {
    name: 'set_skin',
    risk: 'write',
    description:
      'Put a skin on the home screen, or take it off. A skin changes the home screen\'s fonts and colors only; the rest of the app keeps its look. "yc" is the YC skin: warm white, near-black text, orange, in the Outfit font. "none" takes the skin off.',
    params: obj({ skin: s('The skin: "yc", or "none" to take the skin off.', { enum: ['yc', 'none'] }) }, ['skin']),
  },
  {
    name: 'update_task',
    risk: 'write',
    description: 'Change fields on one task, including its checklist (replace it, add lines, tick, untick or remove lines by index from read_item). Only send the fields that change.',
    params: obj({ id: s('Task id.'), changes: taskChange }, ['id', 'changes']),
  },
  {
    name: 'update_event',
    risk: 'write',
    description: 'Change fields on one event (the whole series, if it repeats). Only send the fields that change.',
    params: obj({ id: s('Event id.'), changes: eventChange }, ['id', 'changes']),
  },
  {
    name: 'update_goal',
    risk: 'write',
    description: 'Change fields on one goal, including its status (not-started, in-progress, completed, let-go). Only send the fields that change.',
    params: obj({ id: s('Goal id.'), changes: goalChange }, ['id', 'changes']),
  },
  {
    name: 'update_project',
    risk: 'write',
    description: 'Rename a project, or change its description or deadline.',
    params: obj({ id: s('Project id.'), changes: obj({ name: s('New name.', { max: 120 }), description: s('One line.', { max: 300 }), due: date('Deadline, or "" to clear.') }, [], 'Only the fields to change.') }, ['id', 'changes']),
  },
  {
    name: 'update_note',
    risk: 'write',
    description: 'Change a note: retitle it, add text to the end (append), or replace its whole text (body). Prefer append unless asked to rewrite.',
    params: obj({ id: s('Note id.'), title: s('New title.', { max: 120 }), append: s('Text to add at the end.', { max: 20000 }), body: s('New full text (replaces everything under the title).', { max: 20000 }) }, ['id']),
  },
  {
    name: 'complete_tasks',
    risk: 'write',
    description: 'Mark tasks done, or open again with done false.',
    params: obj({ ids: list('Task ids.', s('Task id.'), { minItems: 1, maxItems: 100 }), done: bool('true = done (default), false = reopen.') }, ['ids']),
  },
  {
    name: 'reschedule',
    risk: 'write',
    description: 'Move tasks (due date), events (date, optional new start), goals (target date) or projects (deadline) to a new date.',
    params: obj(
      {
        items: list(
          'What to move.',
          obj({ kind: s('Item kind.', { enum: ['task', 'event', 'goal', 'project'] }), id: s('Item id.'), date: date('New date.'), time: time('Tasks: new deadline time. Events: new start (end moves with it).') }, ['kind', 'id', 'date']),
          { minItems: 1, maxItems: 100 },
        ),
      },
      ['items'],
    ),
  },
  {
    name: 'add_subtasks',
    risk: 'write',
    description: 'Add subtasks (steps) to an existing task.',
    params: obj({ task_id: s('Task id.'), subtasks: list('Subtask titles, one per step.', s('Subtask.', { max: 200 }), { minItems: 1, maxItems: 30 }) }, ['task_id', 'subtasks']),
  },
  {
    name: 'log_goal_progress',
    risk: 'write',
    description: 'Add to a measured goal\'s current count (e.g. +1 client, +250 dollars). Negative to correct. The goal must have a target.',
    params: obj({ goal_id: s('Goal id.'), amount: num('How much to add.') }, ['goal_id', 'amount']),
  },
  {
    name: 'add_milestones',
    risk: 'write',
    description: 'Add dated checkpoints to a goal or a project.',
    params: obj({ kind: s('Goal or project.', { enum: ['goal', 'project'] }), id: s('Goal or project id.'), milestones: list('Milestones.', milestoneItem, { minItems: 1, maxItems: 30 }) }, ['kind', 'id', 'milestones']),
  },
  {
    name: 'link_to_project',
    risk: 'write',
    description: 'Put existing tasks, events, goals or notes into a project. An item lives in one project, so this moves it if it was in another.',
    params: obj(
      {
        project: projectField,
        items: list('Items to put in.', obj({ kind: s('Item kind.', { enum: LINKABLE }), id: s('Item id.') }, ['kind', 'id']), { minItems: 1, maxItems: 100 }),
      },
      ['project', 'items'],
    ),
  },
  {
    name: 'unlink_from_project',
    risk: 'write',
    description: 'Take items out of whatever project they are in. The items themselves stay.',
    params: obj({ items: list('Items to take out.', obj({ kind: s('Item kind.', { enum: LINKABLE }), id: s('Item id.') }, ['kind', 'id']), { minItems: 1, maxItems: 100 }) }, ['items']),
  },
];

export const goalLinks: ToolMeta[] = [
  {
    name: 'link_to_goal',
    risk: 'write',
    description: 'Put existing tasks, events or notes under a goal (the steps that serve it). An item serves one goal, so this moves it if it was under another. Separate from projects: it can stay in its project too.',
    params: obj(
      {
        goal: goalField,
        items: list('Items to put under it.', obj({ kind: s('Item kind.', { enum: GOAL_KINDS }), id: s('Item id.') }, ['kind', 'id']), { minItems: 1, maxItems: 100 }),
      },
      ['goal', 'items'],
    ),
  },
  {
    name: 'unlink_from_goal',
    risk: 'write',
    description: 'Take tasks, events or notes out from under their goal. The items themselves stay.',
    params: obj({ items: list('Items to take out.', obj({ kind: s('Item kind.', { enum: GOAL_KINDS }), id: s('Item id.') }, ['kind', 'id']), { minItems: 1, maxItems: 100 }) }, ['items']),
  },
];

const subIdx = (d: string) => list(d, num('Subtask index from read_item subtasks.', { min: 0, max: 99, integer: true }), { maxItems: 50 });

export const wave2: ToolMeta[] = [
  {
    name: 'rename_list',
    risk: 'write',
    description: 'Rename a task list (by its id or current name).',
    params: obj({ list: s('The list: id or current name.'), name: s('New name.', { max: 40 }) }, ['list', 'name']),
  },
  {
    name: 'delete_list',
    risk: 'danger',
    description: 'Delete a task list. Its tasks are kept and move to the first list. The first list can never be deleted. Only when clearly asked.',
    params: obj({ list: s('The list: id or current name.') }, ['list']),
  },
  {
    name: 'edit_subtasks',
    risk: 'write',
    description: 'Change a task\'s existing subtasks by index from read_item: rename, tick done, untick, or remove. (To add new ones, use add_subtasks.)',
    params: obj(
      {
        task_id: s('Task id.'),
        rename: list('Subtasks to rename.', obj({ index: num('Subtask index.', { min: 0, max: 99, integer: true }), title: s('New title.', { max: 200 }) }, ['index', 'title']), { maxItems: 50 }),
        tick: subIdx('Subtask indexes to mark done.'),
        untick: subIdx('Subtask indexes to mark not done.'),
        remove: subIdx('Subtask indexes to remove.'),
      },
      ['task_id'],
    ),
  },
  {
    name: 'mark_attendance',
    risk: 'write',
    description: 'Record whether the person went to an event on a day: attended yes, no, or clear to undo the answer.',
    params: obj({ event_id: s('Event id.'), date: date('The day of the event (for a repeating event, which day).'), attended: s('yes, no, or clear.', { enum: ['yes', 'no', 'clear'] }) }, ['event_id', 'date', 'attended']),
  },
  {
    name: 'move_one_day',
    risk: 'write',
    description: 'Move just ONE day of a repeating event to another date or time; the rest of the series stays. (For a one-off event or the whole series, use reschedule.)',
    params: obj({ event_id: s('Repeating event id.'), date: date('The day being moved.'), to_date: date('The new day.'), to_time: time('New start time, or leave out to keep it.') }, ['event_id', 'date', 'to_date']),
  },
  {
    name: 'set_project_done',
    risk: 'write',
    description: 'Mark a project finished, or open it again with done false.',
    params: obj({ id: s('Project id.'), done: bool('true = finished (default), false = reopen.') }, ['id']),
  },
  {
    name: 'pin_project',
    risk: 'write',
    description: 'Pin a project so it shows as the main project on Console.',
    params: obj({ id: s('Project id.') }, ['id']),
  },
  {
    name: 'set_phase',
    risk: 'write',
    description: 'Put an item that is already in a project under one of that project\'s phases (milestone id from read_item), or under none with phase "".',
    params: obj({ project: s('Project id.'), kind: s('Item kind.', { enum: LINKABLE }), id: s('Item id.'), phase: s('Phase (milestone) id, or "" for none.') }, ['project', 'kind', 'id', 'phase']),
  },
  {
    name: 'list_chats',
    risk: 'read',
    description: 'List the person\'s saved chats, newest first, with ids, titles, where each started and when it was last used. Optional words to filter titles.',
    params: obj({ query: s('Words to look for in chat titles.'), limit: num('How many, default 30.', { min: 1, max: 100, integer: true }) }),
  },
  {
    name: 'read_chat',
    risk: 'read',
    description: 'Read the recent messages of one saved chat by id (from list_chats).',
    params: obj({ id: s('Chat id.'), last: num('How many recent messages, default 20.', { min: 1, max: 60, integer: true }) }, ['id']),
  },
  {
    name: 'rename_chat',
    risk: 'write',
    description: 'Rename a saved chat.',
    params: obj({ id: s('Chat id.'), title: s('New title.', { max: 80 }) }, ['id', 'title']),
  },
  {
    name: 'delete_chats',
    risk: 'danger',
    description: 'Delete saved chats by id (from list_chats). Only when clearly asked. The chat you are talking in right now can\'t be deleted this way; the person can delete it from its ⋯ menu.',
    params: obj({ ids: list('Chat ids.', s('Chat id.'), { minItems: 1, maxItems: 100 }) }, ['ids']),
  },
  {
    name: 'download_chat',
    risk: 'read',
    description: 'Download one saved chat to the person\'s device as a text file. Only when they ask for it.',
    params: obj({ id: s('Chat id.') }, ['id']),
  },
];

const ids = (d: string) => list(d, s('File id.'), { minItems: 1, maxItems: 100 });

export const libraryTools: ToolMeta[] = [
  {
    name: 'list_files',
    risk: 'read',
    description: 'List Library files (docs, pages, widgets, links, routines...) with ids, plus the folders and what is in the trash. Optional filters.',
    params: obj({ query: s('Words to look for in file titles.'), folder: s('Only files in this folder.'), kind: s('Only this kind.', { enum: LIB_KINDS }), favorites: bool('Only favorites.') }),
  },
  {
    name: 'read_file',
    risk: 'read',
    description: 'Read one Library file: its text and its older versions.',
    params: obj({ id: s('File id.') }, ['id']),
  },
  {
    name: 'create_files',
    risk: 'write',
    description: 'Make new Library files (a document, a link, a routine write-up...). Each starts as a draft unless status is live. For a visual page, widget or game, use the Sandbox instead.',
    params: obj(
      {
        files: list(
          'Files to make.',
          obj({ title: s('File name.', { max: 120 }), kind: s('Kind (DOC for a document).', { enum: LIB_KINDS }), body: s('What it says.', { max: 20000 }), folder: s('Folder to put it in, or leave out for its kind folder.'), status: s('draft (default) or live.', { enum: ['draft', 'live'] }) }, ['title', 'kind']),
          { minItems: 1, maxItems: 30 },
        ),
      },
      ['files'],
    ),
  },
  {
    name: 'rename_file',
    risk: 'write',
    description: 'Rename a Library file. Only the name changes; no new version.',
    params: obj({ id: s('File id.'), title: s('New name.', { max: 120 }) }, ['id', 'title']),
  },
  {
    name: 'edit_file',
    risk: 'write',
    description: 'Change what a Library file says. Saves a NEW version; the old text stays in its history (restore_version brings it back). Give the whole new text, not a piece. Read it with read_file first.',
    params: obj({ id: s('File id.'), body: s('The whole new text.', { max: 20000 }), title: s('New name too, or leave out.', { max: 120 }) }, ['id', 'body']),
  },
  {
    name: 'duplicate_files',
    risk: 'write',
    description: 'Copy Library files. Each copy is a fresh v1 draft named "... copy".',
    params: obj({ ids: ids('Files to copy.') }, ['ids']),
  },
  {
    name: 'favorite_files',
    risk: 'write',
    description: 'Star files as favorites, or unstar them with on false.',
    params: obj({ ids: ids('Files.'), on: bool('true = favorite (default), false = unfavorite.') }, ['ids']),
  },
  {
    name: 'set_file_status',
    risk: 'write',
    description: 'Make files live (shown everywhere) or draft (only in Studio and All).',
    params: obj({ ids: ids('Files.'), status: s('live or draft.', { enum: ['live', 'draft'] }) }, ['ids', 'status']),
  },
  {
    name: 'restore_version',
    risk: 'write',
    description: 'Bring back an older version of a file (version numbers from read_file). The current text is kept in history.',
    params: obj({ id: s('File id.'), version: num('Version number.', { min: 1, integer: true }) }, ['id', 'version']),
  },
  {
    name: 'move_files',
    risk: 'write',
    description: 'Move files into a folder, or back to their kind folder with folder "".',
    params: obj({ ids: ids('Files.'), folder: s('Folder name, or "" for the kind folder.') }, ['ids', 'folder']),
  },
  {
    name: 'trash_files',
    risk: 'danger',
    description: 'Move files to the trash. Only when clearly asked. They can come back (as drafts) with restore_from_trash until the trash is emptied.',
    params: obj({ ids: ids('Files.') }, ['ids']),
  },
  {
    name: 'restore_from_trash',
    risk: 'write',
    description: 'Bring files back from the trash (index from list_files). They come back as drafts.',
    params: obj({ indexes: list('Trash indexes.', num('Index.', { min: 0, max: 999, integer: true }), { minItems: 1, maxItems: 100 }) }, ['indexes']),
  },
  {
    name: 'empty_trash',
    risk: 'danger',
    description: 'Empty the Library trash for good. Only when clearly asked; it can be undone right after from the card, but not later.',
    params: obj({}),
  },
  {
    name: 'create_folders',
    risk: 'write',
    description: 'Make new Library folders.',
    params: obj({ names: list('Folder names.', s('Name.', { max: 40 }), { minItems: 1, maxItems: 20 }) }, ['names']),
  },
  {
    name: 'rename_folder',
    risk: 'write',
    description: 'Rename a folder the person made (built-in folders can\'t be renamed). Its files go with it.',
    params: obj({ folder: s('Current name.'), name: s('New name.', { max: 40 }) }, ['folder', 'name']),
  },
  {
    name: 'delete_folder',
    risk: 'danger',
    description: 'Delete a folder the person made. Its files are kept and go back to their kind folders. Only when clearly asked.',
    params: obj({ folder: s('Folder name.') }, ['folder']),
  },
  {
    name: 'set_folder_view',
    risk: 'write',
    description: 'Change how a folder looks: icons or list, and sort by name, date or kind, up or down.',
    params: obj({ folder: s('Folder name.'), view: s('icon or list.', { enum: ['icon', 'list'] }), sort: s('name, date or kind.', { enum: ['name', 'date', 'kind'] }), dir: s('asc or desc.', { enum: ['asc', 'desc'] }) }, ['folder']),
  },
];

/* ───────────────────────── removes ───────────────────────── */
export const removes: ToolMeta[] = [
  {
    name: 'delete_items',
    risk: 'danger',
    description:
      'Delete items. Only when the person clearly asked to delete. For a repeating event, scope "one" with date removes just that day; scope "series" removes them all. If it is unclear which, ask first.',
    params: obj(
      {
        items: list(
          'What to delete.',
          obj({ kind: s('Item kind.', { enum: ITEM_KINDS }), id: s('Item id.'), scope: s('Repeating events only.', { enum: ['one', 'series'] }), date: date('With scope "one": the day to remove.') }, ['kind', 'id']),
          { minItems: 1, maxItems: 100 },
        ),
      },
      ['items'],
    ),
  },
];

export const CATALOG: readonly ToolMeta[] = [...reads, ...creates, ...changes, ...goalLinks, ...wave2, ...libraryTools, ...removes];

const BY_NAME = new Map(CATALOG.map((a) => [a.name, a]));
export function getMeta(name: string): ToolMeta | undefined {
  return BY_NAME.get(name);
}

/* ───────────── declarations sent to the model ───────────── */

/** Not in the catalog: it edits the open card itself, so it lives here. */
export const DROP_LINES = 'drop_plan_lines';
const DROP_DECL = {
  name: DROP_LINES,
  description:
    'Take lines off the plan card that is still waiting for approval, by their numbers in the card list. Use it when the person says to remove something, or to change a line: drop it, then stage the corrected version.',
  parameters: { type: 'OBJECT', properties: { lines: { type: 'ARRAY', description: 'Card line numbers, starting at 1.', items: { type: 'INTEGER' } } }, required: ['lines'] },
};

/** The tool list the model is offered: every catalog action, with writes
 *  marked as needing approval, and `drop_plan_lines` at the end unless a
 *  caller asks for a subset (checks do). */
export function declarations(actions: readonly ToolMeta[] = CATALOG): Record<string, unknown>[] {
  return [
    ...actions.map((a) => ({
      name: a.name,
      description: a.risk === 'read' ? a.description : `${a.description} (Goes on the plan card; runs only after the person approves.)`,
      parameters: toGemini(a.params),
    })),
    ...(actions === CATALOG ? [DROP_DECL] : []),
  ];
}
