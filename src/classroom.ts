import { createStore } from './storage';

/* Classroom: courses with progress, sections, tutorials.
 *
 * CR8 (course progress + lessons + quiz), CX8 (four sections: blurb +
 * yours + discover + create CTA) and TUT12 (tutorial steps) are the
 * mockup's own copy, verbatim. Progress writes back (lesson done flips,
 * percent recomputes); quiz answers are pure (right/wrong pick out).
 */

export interface CourseLesson {
  t: string;
  done: boolean;
}

export interface CourseQuiz {
  q: string;
  right: string;
  wrong: string;
}

export interface Course {
  /** Progress percent — the mockup's c.p. Recomputed from lessons. */
  p: number;
  les: CourseLesson[];
  q: CourseQuiz;
  /** Flashcards: front, back. They live on the course, not in a side tab. */
  fc: [string, string][];
}

export const COURSES: Record<string, Course> = {
  Spanish: {
    p: 42,
    les: [
      { t: 'Lesson 4 · Ordering food', done: true },
      { t: 'Lesson 5 · The past tense', done: false },
      { t: 'Lesson 6 · Giving directions', done: false },
    ],
    q: { q: 'How do you say "the bill, please"?', right: 'La cuenta, por favor', wrong: 'La cuenta, gracias' },
    fc: [
      ['the bill, please', 'la cuenta, por favor'],
      ['where is the station?', '¿dónde está la estación?'],
    ],
  },
  'AI Engineering': {
    p: 30,
    les: [
      { t: 'Ch 2 · Prompts as programs', done: true },
      { t: 'Ch 3 · The harness', done: false },
      { t: 'Ch 4 · Memory that lasts', done: false },
    ],
    q: {
      q: 'What does a harness actually do?',
      right: 'Keeps the model on the current task',
      wrong: 'Gives it a bigger context window',
    },
    fc: [
      ['a harness', 'the loop that keeps the model on task'],
      ['a context window', 'how much it can hold at once — not the same thing'],
    ],
  },
};

export const COURSE_ORDER = Object.keys(COURSES);

/** Hero: what continues — the mockup's Spanish L5 card. */
export const CONTINUE = { course: 'Spanish', lesson: 'Lesson 5 of 12 — The past tense' };

export interface CxSection {
  blurb: string;
  yours: string[];
  discover: string[];
  create: string;
}

export const SECTIONS: Record<string, CxSection> = {
  Courses: {
    blurb: 'Structured subjects with lessons, quizzes and progress.',
    yours: ['Spanish · Lesson 5 of 12', 'AI Engineering · Ch 3'],
    discover: ['Physics', 'Design basics', 'Public speaking'],
    create: 'Create a course',
  },
  Training: {
    blurb: 'Professional material built for your team. Assigning happens in Guild.',
    yours: ['Sales onboarding · assigned to you', 'Onboarding · you assigned'],
    discover: ['Safety basics', 'New hire checklist'],
    create: 'Create a training',
  },
  Digest: {
    blurb: 'Drop in a link, video or book — get the key points. No lesson plan, no progress.',
    yours: ['gbrain teardown', 'Speech as programming'],
    discover: ['Fed rate explainer', 'Weekly AI news'],
    create: '',
  },
  'App tutorials': {
    blurb: 'How to get the most from each part of Eumae. Reference only.',
    yours: ['Using Chat', 'Using Studio', 'Using Console', 'Using Library', 'Using Classroom', 'Using Guild'],
    discover: [],
    create: '',
  },
};

export const SECTION_ORDER = Object.keys(SECTIONS);
export const TUTORIALS: Record<string, string[]> = {
  'Using Chat': [
    'Open Chat and ask for anything — a draft, a plan, a lesson.',
    'Type / to bring up modes, roles and skills.',
    'Attach a file from + when the chat needs context.',
  ],
  'Using Studio': [
    "Studio holds everything you've made — drafts, published, every version.",
    'Open anything to see it full; text pieces open in the editor.',
    'Publish when it is ready and it files into Library.',
  ],
  'Using Guild': [
    'Guild is people: messages, requests, assigned work, the marketplace.',
    'Pin a conversation or the marketplace to your Guild page.',
    'Classroom builds training; Guild assigns it.',
  ],
  'Using Console': [
    'Console is right now: tasks, calendar, the briefing.',
    'Hold a page to edit; add widgets Quick or Full.',
    'Full pages live in the menu.',
  ],
  'Using Library': [
    'Library holds published and saved things only.',
    'Drafts live in Studio until you publish them.',
    'Folders, by type, recent — same items, different lenses.',
  ],
  'Using Classroom': [
    'Courses keep progress; Digest is on-demand answers.',
    'Assigned training appears here; progress flows back to Guild.',
    'Lessons happen here or in Chat — progress counts either way.',
  ],
};

export interface DigestItem {
  t: string;
  k: string;
  d: string;
  /** Saved at, ms. Absent on the seed rows. */
  at?: number;
  /** The link you pasted, when the title is not the link itself. */
  u?: string;
}

/* Digest rows — the mockup's dg() three. */
export const DIGEST: DigestItem[] = [
  { t: "gbrain teardown — Garry Tan's memory system", k: 'VID', d: 'YouTube · 18:24' },
  { t: 'Speech as programming', k: 'VID', d: 'Video · 12:48' },
  { t: 'Fed rate explainer', k: 'LINK', d: 'Article · 6 min read' },
];

export interface CxState {
  done: Record<string, string[]>;
  /** Digest entries you saved. Absent on old saves — the seed three show
   * until the first save; after that this list is the whole truth, even
   * when it is empty (deleting every row must not bring the seeds back). */
  digest?: DigestItem[];
  /** Flashcard indexes you know, per course. */
  known?: Record<string, number[]>;
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function normDone(v: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, list] of Object.entries(v as Record<string, unknown>)) out[k] = strList(list);
  return out;
}

function normKnown(v: unknown): Record<string, number[]> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, number[]> = {};
  for (const [k, list] of Object.entries(v as Record<string, unknown>)) {
    if (Array.isArray(list)) out[k] = list.filter((n): n is number => typeof n === 'number');
  }
  return out;
}

/* Undefined means "never saved a digest" — that is the only case where the
 * mockup's three rows show. An empty list is a real answer and stays empty. */
function normDigestList(v: unknown): DigestItem[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.filter(
    (x): x is DigestItem =>
      !!x && typeof x === 'object' && typeof (x as DigestItem).t === 'string' && typeof (x as DigestItem).k === 'string',
  );
}

const store = createStore<CxState>('eumae:classroom', {
  seed: () => ({ done: {} }),
  normalize: (parsed) => {
    const o = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
    return { done: normDone(o.done), known: normKnown(o.known), digest: normDigestList(o.digest) };
  },
});

function load(): CxState {
  return store.read();
}

function save(s: CxState): void {
  store.write(s);
}

/* Undo + sync doors, the same shape as the other stores. */
export function snapshotClassroom(): CxState {
  return JSON.parse(JSON.stringify(load())) as CxState;
}

export function restoreClassroom(s: CxState): void {
  save(s);
}

/* Lessons done = seed flags + stored extras. Percent = done/total. */
export function courseProgress(name: string): number {
  const c = COURSES[name];
  if (!c) return 0;
  const extra = load().done[name] || [];
  const done = c.les.filter((l) => l.done || extra.includes(l.t)).length;
  return Math.round((done / Math.max(1, c.les.length)) * 100);
}

export function isLessonDone(course: string, lesson: string): boolean {
  const c = COURSES[course];
  if (!c) return false;
  const seed = c.les.find((l) => l.t === lesson);
  if (seed?.done) return true;
  return (load().done[course] || []).includes(lesson);
}

export function markLessonDone(course: string, lesson: string): void {
  const s = load();
  const list = s.done[course] || [];
  if (!list.includes(lesson) && (COURSES[course]?.les.some((l) => l.t === lesson) ?? false)) {
    /* Spread the state: writing `{ done }` alone would wipe the digest and
       the flashcard marks on the same store. */
    save({ ...s, done: { ...s.done, [course]: [...list, lesson] } });
  }
}

/* Quiz answer: which button is right — the mockup's qA(el,ok). Pure. */
export function quizRight(course: string): string | null {
  return COURSES[course]?.q.right ?? null;
}

/* ── Flashcards on a course ──────────────────────────────────────────────── */

export function flashcards(course: string): [string, string][] {
  return COURSES[course]?.fc ?? [];
}

export function isCardKnown(course: string, index: number): boolean {
  return (load().known?.[course] ?? []).includes(index);
}

export function markCardKnown(course: string, index: number): void {
  const s = load();
  const list = s.known?.[course] ?? [];
  if (list.includes(index) || !COURSES[course]?.fc[index]) return;
  save({ ...s, known: { ...(s.known ?? {}), [course]: [...list, index] } });
}

/* ── The Digest you keep ─────────────────────────────────────────────────── */

/* What is in the Digest: yours in front of the mockup's three, until you
 * save one. Returns a copy, so a caller cannot mutate the seeds. */
export function digestItems(): DigestItem[] {
  return [...(load().digest ?? DIGEST)];
}

/* Save a link, a video or a book. The kind is read off the string — that is
 * the pill's job, not a form's. Returns the sentence for the toast. */
export function addDigest(raw: string): string {
  const v = raw.trim().slice(0, 2000);
  if (!v) return 'Paste a link, or name the video or book.';
  const list = digestItems();
  if (list.some((x) => (x.u ?? x.t).toLowerCase() === v.toLowerCase())) return 'That is already in the Digest.';
  let host = '';
  try {
    host = new URL(v).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  const k = /youtu\.?be|vimeo|\.mp4|video/i.test(v) ? 'VID' : /\.(pdf|epub|mobi)|book/i.test(v) ? 'BOOK' : 'LINK';
  const kind = k === 'VID' ? 'Video' : k === 'BOOK' ? 'Book' : 'Link';
  const row: DigestItem = { t: host || v.slice(0, 80), k, d: `${kind} · saved just now`, at: Date.now() };
  if (host) row.u = v;
  save({ ...load(), digest: [row, ...list] });
  return 'Saved to the Digest.';
}

export function removeDigest(index: number): boolean {
  const list = digestItems();
  if (!list[index]) return false;
  save({ ...load(), digest: list.filter((_, i) => i !== index) });
  return true;
}
