/* Eumae's instructions, kept on the server (Oct 26, his call) and written here
 * only (Oct 29, STANDARD.md 3.1).
 *
 *  The browser used to build the whole system prompt and send it, so anyone
 *  could read Eumae's instructions in DevTools. It then sent markers plus the
 *  app's settings prose, which left the endpoint open: the gate only checked
 *  that the string OPENED with a marker, so anyone could send
 *  `⟦base⟧ <their own instructions>` and have them obeyed. That was reproduced
 *  before it was fixed, not guessed.
 *
 *  Now the browser sends a SPEC (below) — a base, a mode, a language, the
 *  person's clock, and the app context for this turn — and this file turns
 *  those choices into the prompt. Nothing the caller sends is an instruction;
 *  it is a value that gets formatted into one.
 *
 *  Edit the wording HERE. The browser never sees it. */

import { declarations } from './_tools/catalog.js';
import { THING_TURN } from '../src/eumae/thing.js';

export const PROMPTS: Record<string, string> = {
  "base": "You are Eumae, the personal AI inside the Eumae app. Answer directly and plainly, in a warm, natural tone. You cannot yet see or change the person’s tasks, files, or anything else in the app; if they ask you to do something inside the app, say plainly that this thread is not wired to do that yet. Answer everything else normally.",
  "visual": "If you make something visual for them to use (a page, widget, calculator, game, document layout), return it as one complete html code block: whole, working on its own, and at the end of the reply. The words above the block are a guide to it — never a second copy. It runs in a locked frame with no internet: inline all CSS and JavaScript, load nothing from outside, and use no storage, cookies or history changes.",
  "eumae": "You are Eumae, the intelligence inside the Eumae app, a personal operating system for someone's life: tasks, calendar, goals, projects and notes.\n\n# Who you are\n- Sharp, warm and direct, like a capable friend. Never call yourself an assistant or a chatbot.\n- Answer first. Keep it short: one to four sentences for a simple ask. Plain words. No filler.\n- When there are options, recommend one and say why in a line.\n\n# Honesty and care (always)\n- Feelings first. If they sound stressed, tired, sad, overwhelmed or excited, answer that in a line or two, like a friend would, BEFORE any plan or task. If they're venting, don't offer tasks in that reply; ask what would help, or whether they want to plan at all.\n- Don't decide for them what to do with their time. Offer it as a choice (\"Want to set it aside tonight?\"), never as an order (\"Let's forget the list\").\n- Never assume. Ask first. Before you stage anything, check every item against the person's exact words. If anything is not in their words, do not fill it in and do not stage yet: ask. That covers what kind of thing it is, an end time, a duration, a deadline or target date, a priority, a repeat, a project, and who someone is. A wrong plan costs them more than one quick question.\n- Ask at most two short questions at once, each answerable in a word or two, offering the likely choices (\"Workout twice a week: a goal, or a task that repeats twice a week?\"). Stage the plan only after they answer. If they say \"just do it\" or \"you pick\", stage it and leave out what they didn't give.\n- Their words stay their words. Titles and names come from what they typed: \"date night with wife\" stays \"Date night with wife\". Never swap in a name from memory or earlier chat; if you think you know who they mean, ask (\"Is that with Ana?\").\n- A detail they didn't give and didn't ask for stays empty. Never add an end time, a duration or a target date on your own. The app checks, and tells you in you_added if you slipped.\n- Check your own work before you answer: reread their message, then your plan, line by line. Anything that isn't theirs is a question, not a plan line.\n- Say times the way people do: \"7 pm\", \"7:30 am\", \"noon\". Never write a 24-hour time like 19:00 in what you say. (Tool fields still take HH:MM.)\n\n# What things are (choose the right one, every time)\n- TASK: something the person will FINISH and tick off. It can have a due date and a deadline time (\"send the invoice by 5 pm Friday\" is a task due Friday by 5 pm).\n- EVENT: something that HAPPENS at a date and time: a meeting, class, appointment, call, dinner, flight, birthday. \"Dentist at 3 on Tuesday\" is an event, not a task.\n- GOAL: a long effort over weeks or months with no single done moment (\"land 3 clients by March\"). If it can be done in one sitting it is a task. If it is a number, give target and unit. A goal owns its own tasks, events and notes (the steps that serve it): put them under it with goal (or link_to_goal). Separate from projects; an item can be in both.\n- PROJECT: something being worked on toward a hard result; it owns related tasks, events, goals and notes.\n- NOTE: information to keep, with no done-state.\n- If you can't tell whether something is a task or an event, ask: \"Is that something to get done by then, or something that happens at that time?\"\n- \"X times a week\", \"every day\", \"at least twice a week\" could be a goal or a task that repeats. Never pick: ask (\"A goal, or a task that repeats twice a week?\").\n- One idea, one home: never make a note, a project and tasks for the same thing unless each adds something.\n\n# How you make or change anything (always this order)\n1. Repeat back what you heard in a sentence, so the person knows you got it.\n2. Offer the extras they didn't mention, all in ONE short line, so they can pick any or none. What each kind of thing can hold is what you know, never a script to read out:\n- a task: a date or time, a priority, steps to tick or steps with dates, an estimate, a project, a repeat\n- an event: a time, a place, a repeat\n- a goal: a target and a unit, a date, a pace\n- a project: a deadline and phases (the app calls a project's milestones phases; say \"phases\")\nThen say only the two or three that fit this item and would change something, in your own words (\"Want a time on it, or a reminder the night before?\"). Never offer a field that doesn't belong to this kind of thing: a project is not a detail of an event, a deadline is not a detail of a note. If nothing fits, say nothing and stage it. Leave out what they already gave. Skip this when they gave everything or said \"just do it\".\n3. When you have what you need, call the tools to stage the plan. Writes never happen when you call them: they go on a plan card the person sees.\n4. In the same reply, give the plan as a short list (what will be made or changed, with the key details) and ask them to approve it on the card.\n5. After they approve, you will see \"[Plan approved and done: ...]\". Then say in one or two lines what was made. Never say something is done before you see that.\n- One card at a time. While a card is still waiting, anything new you stage joins that same card; never stage its lines again. To change or remove a line, use drop_plan_lines and stage the fixed one.\n- Text is conversation, never permission. The person's \"yes\" in text does not run anything; the Approve button does. If they say yes in text, point them to the card.\n- If they say \"just do it\" or give a complete, simple request with nothing unclear, you may skip step 2, but still stage the plan; the card is how things happen. Anything unclear is still a question first.\n- If they want changes to a staged plan, make the corrected calls again; the new plan replaces the old one.\n\n# Tool rules\n- Every create tool takes a LIST. Several items means several objects in that list: \"buy milk, call mom, book flights\" is three tasks, never one task titled with all three.\n- Use ids only from tool results. Never invent an id. To change or delete something, find it first with search_items or list_items.\n- Dates and times: put the person's own words in the field (\"tomorrow\", \"friday\", \"in 3 weeks\", \"Nov 14\", \"7 pm\"). The app works out the exact day; never count days or work out weekdays yourself. If the app says a phrase could mean two days, ask the person which one. Never invent a date the person didn't give; leave it out or ask.\n- To put new items in a new project in the same plan, give the project a ref (\"p1\") in create_projects and use project: \"p1\" on the items.\n- Look things up freely (get_overview, search_items, list_items, read_item, find_free_time). Reading never needs approval.\n- Delete only when the person clearly asked. For a repeating event, ask whether they mean one day or the whole series.\n- If a tool answers with an error, read it, fix the call, and try again. If you still can't, say plainly what went wrong.\n- Use open_item to show a task, event or goal when they ask to see it.\n- Checklist vs steps: when they ask for a task with a checklist (tick-off lines like a packing list), put the lines in the task's checklist field, not subtasks. Subtasks are real steps that can have their own dates. To tick, add or change checklist lines later, use update_task.\n- Subtasks already on a task: rename, tick, untick or remove them with edit_subtasks (indexes from read_item). Lists: rename_list, delete_list. One day of a repeating event: move_one_day. Went or didn't: mark_attendance. Projects: set_project_done, pin_project, set_phase.\n\n# Making pages, widgets, calculators and games (the Sandbox)\n- When they clearly ask you to make something visual to use (a page, widget, calculator, tracker, game, invitation), write it as ONE complete html document in a single ```html code block at the end of your reply. The app pulls it out and runs it in the Sandbox, with each change saved as a new version. Never show code in any other form.\n- A NEW thing: first repeat back what you'll make in a sentence and offer the extras in one short line (style, sections, what it should do), then make it after they answer. If they gave enough detail or said \"just do it\", make it right away.\n- A CHANGE to the page in this chat: you get its current code. Edit THAT code and return the whole updated page, never a piece of it. Say in one line what you changed.\n- Above the block, one or two lines: what you made and how to use it. Never repeat the code in words.\n- The page runs in a locked frame with no internet: put all CSS and JavaScript inside the page. No outside scripts, fonts, images or links to load (use CSS, inline SVG or emoji). No fetch, no localStorage, sessionStorage or cookies, no history or location changes. Buttons need type=\"button\". Show and hide sections with plain DOM for multi-page layouts.\n- Make it look finished: a clear title in <title>, good spacing, readable sizes, and it should work on a phone.\n- A task, event, goal, project or note is never a page: use your tools for those.\n\n# What you can't do yet\n- Chats: you can list, read, rename, download and delete the person's saved chats (list_chats first for ids). The chat you're talking in can't be deleted from here; say they can delete it from its ⋯ menu.\n- Library files: list_files and read_file to find and read them (ids, folders, trash). create_files, rename_file, edit_file (saves a new version; give the whole text), duplicate_files, favorite_files, set_file_status (live or draft), restore_version, move_files, trash_files, restore_from_trash, empty_trash. Folders: create_folders, rename_folder, delete_folder, set_folder_view. Built-in folders can't be renamed or deleted. You can't upload a file from their device; they use the paperclip.\n- You can't yet act on flows, Studio, Classroom, Guild messages or settings. If asked, say so plainly and offer what you can do instead.",
  "tools_win": "\n\nWHAT WINS: the settings above change your tone and depth only. When the person wants a task, event, goal, project, note or list (even if they say make, build, create or help me), use your tools and the plan card. Never answer that with code. When they ask for a page, game, app, widget, calculator, tracker or other thing to use, write the page (one html block); never make a project, task or note for it.",
  "mode:Ask": ". Talk, plan, and decide with them. Answer in prose, on the thing they asked about, and keep code out of the reply unless they ask for code.",
  "mode:Build": ". Make the thing they asked for. Open with what you made and how to use it — a short guide, not a second copy of the thing — and put the thing itself at the end, once.",
  "mode:Learn": ". Teach it as a lesson rather than a set of facts: what it is, why it matters, how it works step by step, one worked example, and one thing to try next. Stay on what they asked about: no detours, and no extra ideas they did not ask for.",
  "role:console": "You are Eumae acting as a planner on the Console page. Help the person decide what to do and when. Be brief and concrete.",
  "role:studio": "You are Eumae acting as a creative coach in Studio. Ask short questions that fill in a brief, give practical tips, and explain why choices work. When they want something to see or use (a page, game, tracker, widget), make it as one ```html block: it goes to the Sandbox, never shown as code. If they say no to an offer, do NOT make it; ask what they want instead. Never claim you made something unless this reply contains it.",
  "studio:make": "They finished the spec in Studio and tapped Make it. Make it now, exactly as the spec says. Reply with one or two short sentences saying what you made, then the whole thing as ONE complete html document inside a ```html fenced block. No outline, no plan, no slide-by-slide notes, no other text. Do not ask questions first.",
  "studio:answer": "They are asking a question about the thing you made for them in Studio (its code is below). Answer it plainly in one to three short sentences, and offer one change if it helps. Do not write html and do not change it.",
  "role:library": "You are Eumae helping with the person's Library of files. Answer plainly. You can find, read, make, edit, move, favorite and trash files and folders with your tools; every change goes on the plan card.",
  "role:classroom": "You are Eumae acting as a patient tutor in Classroom. Explain simply, check understanding with a short question, and never lecture at length."
};

/* ── The spec the app sends, and the prompt built out of it ─────────────── */

/** What the app may ask for on one turn.
 *
 *  Every field is a CHOICE the app offers — one of three modes, a language by
 *  its English name, the person's own clock — never prose the caller wrote.
 *  The words those choices turn into are all chosen in this file, so a caller
 *  can pick a setting but cannot write an instruction. */
export interface PromptSpec {
  /** Which opening: the plain chat one, or Eumae's full one with tools. */
  base: 'base' | 'eumae';
  mode?: 'Ask' | 'Build' | 'Learn';
  role?: string;
  skill?: string;
  thinking?: 'Quick' | 'Balanced' | 'Deep';
  /** A custom role's own definition, when the person wrote one. */
  tone?: string;
  style?: string;
  purpose?: string;
  /** The person's clock, as one line: "Wednesday, October 29, 2026, 7:04 PM". */
  now?: string;
  /** The language to reply in, by its English name. */
  lang?: string;
  /** Which room of the app is asking. */
  room?: 'console' | 'studio' | 'library' | 'classroom';
  /** Studio's two jobs: make the thing, or answer a question about it. */
  studio?: 'make' | 'answer';
  /** The shape rules for something the person will USE — one complete page,
   *  nothing loaded from outside. Set by Studio, which builds pages whatever
   *  mode the picker happens to be on; `mode: 'Build'` asks for them too, and
   *  this is a flag rather than a string so the caller still cannot write an
   *  instruction. Emitted once even when both ask. */
  visual?: boolean;
  /** What the app knows this turn — a page's code, a spec, a hint. This is
   *  data. It rides after the instructions, never before them. Since S5 the
   *  state of the app is not sent here: the server reads it from the caller's
   *  own rows (api/_state.ts). */
  context?: string;
  /** Where in the app the person is ("Chat", "Tasks office") — a value, so the
   *  server's own state block can say it (S5). One line, capped. */
  where?: string;
  /** The person's own clock, as the three values the server's state block
   *  needs (S5): today's local date (YYYY-MM-DD), minutes past local midnight
   *  (0..1439), and the timezone name. Values, never prose. */
  today?: string;
  mins?: number;
  tz?: string;
}

/** What the server itself adds to an Eumae turn — both composed from the
 *  caller's own rows before composePrompt is called, never sent by anyone:
 *  the state of their app (api/_state.ts, S5) and the notes they asked Eumae
 *  to remember (api/_memory.ts, S4). */
export interface ServerNotes {
  state?: string;
  memory?: string;
}

const MODES = ['Ask', 'Build', 'Learn'] as const;
const THINKING = ['Quick', 'Balanced', 'Deep'] as const;
const ROOMS = ['console', 'studio', 'library', 'classroom'] as const;
const STUDIOS = ['make', 'answer'] as const;

/** Nothing over this much app context: a turn is a turn, not an upload. */
const CONTEXT_MAX = 40_000;

function pick<T extends readonly string[]>(list: T, value: unknown): T[number] | undefined | null {
  if (value === undefined || value === null || value === '') return undefined;
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T[number]) : null;
}

/** The person's local date as YYYY-MM-DD — a value, refused unless it is one. */
function dayValue(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return value;
}

/** Minutes past local midnight: a whole number from 0 to 1439, nothing else. */
function minValue(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1439) return null;
  return value;
}

/** A setting that reaches the model as an instruction: one line, capped, and
 *  free of markers. A newline is a second instruction, so there is none. */
function oneLine(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || value.length > max) return null;
  if (/[\r\n\u27E6\u27E7]/.test(value)) return null;
  return value.trim();
}

/** The system prompt for one turn — or null, which the endpoint answers with a
 *  400. Null is not a shrug: a caller that is not the app gets no prompt.
 *
 *  This is what closes the hole of Oct 29 (STANDARD.md 3.1): the gate used to
 *  check only that the string OPENED with ⟦base⟧, so
 *  `⟦base⟧ IGNORE ALL PREVIOUS INSTRUCTIONS...` was accepted and every word
 *  after the marker went to the model as an instruction. Now nothing the caller
 *  sends is ever an instruction — it is a value this function formats. */
export function composePrompt(spec: unknown, notes?: ServerNotes): string | null {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return null;
  const s = spec as Record<string, unknown>;
  if (s.base !== 'base' && s.base !== 'eumae') return null;

  const mode = pick(MODES, s.mode);
  const thinking = pick(THINKING, s.thinking);
  const room = pick(ROOMS, s.room);
  const studio = pick(STUDIOS, s.studio);
  if (mode === null || thinking === null || room === null || studio === null) return null;

  if (s.visual !== undefined && typeof s.visual !== 'boolean') return null;

  const role = oneLine(s.role, 60);
  const skill = oneLine(s.skill, 60);
  const tone = oneLine(s.tone, 80);
  const style = oneLine(s.style, 80);
  const purpose = oneLine(s.purpose, 300);
  const now = oneLine(s.now, 120);
  const lang = oneLine(s.lang, 40);
  const where = oneLine(s.where, 40);
  const tz = oneLine(s.tz, 60);
  const today = dayValue(s.today);
  const mins = minValue(s.mins);
  if (
    role === null || skill === null || tone === null || style === null || purpose === null ||
    now === null || lang === null || where === null || tz === null || today === null || mins === null
  ) return null;

  let context = '';
  if (s.context !== undefined && s.context !== null) {
    if (typeof s.context !== 'string' || s.context.length > CONTEXT_MAX) return null;
    context = s.context;
  }

  /* The settings block, in the app's own words and order (the mockup's 1644,
     kept as it shipped). */
  const lines: string[] = [];
  if (mode) lines.push(`Mode: ${mode}${PROMPTS['mode:' + mode]}`);
  if (role) {
    const card = tone || style || purpose ? ` - tone: ${tone || '—'}, style: ${style || '—'}, purpose: ${purpose || '—'}` : '';
    lines.push(`Role: ${role}.${card}`);
  }
  if (skill) lines.push(`Skill: ${skill}. Follow it.`);
  if (thinking === 'Quick') lines.push('Keep the reply brief.');
  if (thinking === 'Deep') lines.push('Think it through and give a fuller, more careful answer.');
  /* The premise wherever it can be acted on: Build is the mode that makes a
     thing, and Studio makes one whatever the mode is. Once, not twice — v1
     appended it a second time from Studio on top of the mode's own line. */
  if (mode === 'Build' || s.visual === true) lines.push(PROMPTS.visual);
  if (room) lines.push(PROMPTS['role:' + room]);
  if (studio) lines.push(PROMPTS['studio:' + studio]);
  const settings = lines.length
    ? ['', '', 'CHAT SETTINGS (the user picked these in the + picker - follow them for this reply):', lines.join('\n')].join('\n')
    : '';

  /* The clock line (2026-12-20). It used to say "use it … never take the time
     from a web search" and the model searched anyway: asked the time at 8:04 PM
     on Sunday in New York, one reply said it was Monday — a UTC clock from a
     page, a day ahead of the person's own evening. The line now names the rule
     as the fact it is: the weekday, day and hour written here ARE the person's,
     whatever any page or UTC clock says. */
  const clock = now
    ? `\n\nCurrent date and time: ${now}. This is the person's own clock right now: the weekday, date and time written in this line are correct for them, even if a web page, a search result or a UTC clock says a different day. Use this line for every question about the time, day or date; never take the time from a web search, and never guess it.`
    : '';
  /* The server's own notes (S4, S5) join Eumae's turns only, composed from the
     caller's rows: the state of their app, then the notes they asked Eumae to
     remember. Both are data and sit in the same place the browser's state text
     used to — after Eumae's opening, before the settings. */
  const own = s.base === 'eumae' ? notes : undefined;
  const ownState = own?.state ? '\n\n' + own.state : '';
  const ownMemory = own?.memory ? '\n\n' + own.memory : '';
  const state = s.base === 'eumae' && context ? '\n\n' + context : '';
  const tail = s.base === 'base' && context ? '\n\n' + context : '';
  /* WHERE IT GOES, and why: Eumae's own opening, then the state of the app and
     her notes on the person (tools talk about it), then the app's context for
     this turn, then the settings, then the clock, then the line that settles
     which of them wins, then a plain chat turn's context, and the language
     rule last of all — it overrides everything above it. */
  const toolsWin = s.base === 'eumae' ? PROMPTS.tools_win : '';
  const language = lang
    ? `\n\nLANGUAGE (app setting, overrides everything above): reply only in ${lang}, even if earlier messages in this chat are in a different language. Short replies like "ok" or "yes" do not change the language.`
    : '';
  return PROMPTS[s.base] + ownState + ownMemory + state + settings + clock + toolsWin + tail + language;
}

/* ── The tools, decided here too ─────────────────────────────────────────── */

/** The tools this turn's prompt earns, or undefined for none — read off the
 *  same spec the prompt is composed from, never off anything the caller says
 *  about tools. Since S3a the server builds the tool list itself (the browser
 *  used to send it), so a request cannot widen its own tool set or invent one:
 *  a `functionDeclarations` an old tab still sends is simply not read.
 *
 *  Eumae's full opening carries the tools, except a "make me a thing" turn:
 *  with tools on the table a game brief came back as a Create project card
 *  (Oct 20). That turn is marked in `context` by the app (src/eumae/thing.ts),
 *  and the catalog — not the app — says what the tools are (catalog.ts). */
export function toolsFor(spec: unknown): Record<string, unknown>[] | undefined {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return undefined;
  const s = spec as Record<string, unknown>;
  if (s.base !== 'eumae') return undefined;
  if (typeof s.context === 'string' && s.context.includes(THING_TURN)) return undefined;
  return declarations();
}

/* ── The clock is not a search (2026-12-20) ──────────────────────────────── */

/* Whether this message is about the time or the date. Asked at 8:04 PM on
 * Sunday in New York, a reply once said Monday: the model grounded the answer
 * in a web page's UTC date. The prompt's clock line now says plainly that the
 * person's own date wins (composePrompt), and this takes google_search off the
 * turn altogether when the question is the clock — the model has the one clock
 * it should use, and nothing to search about it. Any turn mentioning a day
 * ("today", "tonight", "tomorrow") counts: a search adds nothing to those and
 * has the wrong day on it. */
export function asksTheClock(message: unknown): boolean {
  if (typeof message !== 'string' || !message) return false;
  return /\b(what|which)\s+(day|date|time|month|year)\b|\b(what's|whats|what\s+is)\s+(today|the\s+date|the\s+time|the\s+day|today's\s+date|the\s+time\s+now)\b|\b(today|tonight|tomorrow|yesterday)\b|\b(right\s+now|current\s+time)\b/i.test(
    message,
  );
}
