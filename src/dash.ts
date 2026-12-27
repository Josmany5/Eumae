import { createStore } from './storage';

/* Dashboard layout: which widgets live on which Console page, and at what
 * size. Fields follow the mockup's second rCon layer (`dash8.pages`,
 * `wsz10`): pages are arrays of widget ids, size is quick/full per widget.
 * The default pages are the mockup's own seed. Edit (add/remove/reorder/
 * resize) writes here — one reader, one writer.
 */

export type WidgetId =
  | 'tl8'
  | 'today8'
  | 'week8'
  | 'goals8'
  | 'brief8'
  | 'pj8'
  | 'art8';

export type WidgetSize = 'quick' | 'full';

export const WIDGET_IDS: WidgetId[] = ['tl8', 'today8', 'week8', 'goals8', 'brief8', 'pj8', 'art8'];

export const WIDGET_TITLES: Record<WidgetId, string> = {
  tl8: 'Timeline',
  today8: "Today's tasks",
  week8: 'This week',
  goals8: 'Active goals',
  brief8: 'Eumae noticed',
  pj8: 'Pinned project',
  art8: 'Latest artifact',
};

/* Widget icons, from the mockup's WIC10 — all exist in icons.tsx. */
export const WIDGET_ICONS: Record<WidgetId, string> = {
  tl8: 'clk',
  today8: 'chk',
  week8: 'cal',
  goals8: 'str',
  brief8: 'zap',
  pj8: 'fol',
  art8: 'doc',
};

/* Half-width widgets when 2+ share a page — the mockup's HALC. */
const HALF: WidgetId[] = ['goals8', 'pj8', 'art8'];

export function isHalf(id: WidgetId, pageLen: number): boolean {
  return pageLen > 1 && HALF.includes(id);
}

export interface Dashboard {
  pages: WidgetId[][];
  sizes: Partial<Record<WidgetId, WidgetSize>>;
  /** User-chosen page names, by index. Missing = the default name. */
  names?: string[];
  /** A pinned project's id per page index ('' for a widget page). That page
   *  shows the whole project, not widgets (his call, Oct 21). */
  proj?: string[];
}

const KEY = 'eumae:dash';

const store = createStore<Dashboard>(KEY, {
  seed: () => seed(),
  normalize: (parsed) => {
    const d = dropRetired(parsed);
    return isDashboard(d) ? migrate(d) : seed();
  },
});

/* Widgets retired with their rooms: the Guild's Notifications widget ('nts8')
   went with the Guild (clean cut, Dec 26). A saved layout that still holds it
   keeps everything else instead of resetting. */
const RETIRED = ['nts8'];
function dropRetired(d: unknown): unknown {
  if (!d || typeof d !== 'object') return d;
  const o = d as Record<string, unknown>;
  if (!Array.isArray(o.pages)) return d;
  const pages = o.pages.map((p) => (Array.isArray(p) ? p.filter((w) => !RETIRED.includes(w as string)) : p));
  let sizes = o.sizes;
  if (sizes && typeof sizes === 'object') {
    sizes = Object.fromEntries(Object.entries(sizes as Record<string, unknown>).filter(([k]) => !RETIRED.includes(k)));
  }
  return { ...o, pages, sizes };
}

function load(): Dashboard {
  return store.read();
}

/* Names for the seeded pages; later pages fall back to "Page N". */
export const CONSOLE_PAGE_NAMES = ['Today', 'Work'];

/* Oct 18 seed (his call): one column. Today = the Timeline, the This week
   mini strip and the briefing; the rest swipe to Work. The
   old task-list widget stays in + Add. */
const SEED_PAGES: WidgetId[][] = [
  ['tl8', 'week8', 'brief8'],
  ['goals8', 'pj8', 'art8'],
];

function seed(): Dashboard {
  return { pages: SEED_PAGES.map((p) => [...p]), sizes: {} };
}

/* One-time move to the Oct 18 layout: a stored dashboard without the Timeline
   gets the new Today and Work pages; any extra pages the user made stay, minus
   widgets now placed on the first two, and so do their page names. */
function migrate(d: Dashboard): Dashboard {
  if (d.pages.some((p) => p.includes('tl8'))) return d;
  const placed = new Set<WidgetId>(SEED_PAGES.flat());
  const extra = d.pages.slice(2).map((p) => p.filter((w) => !placed.has(w)));
  const next: Dashboard = { pages: [...SEED_PAGES.map((p) => [...p]), ...extra], sizes: d.sizes ?? {}, names: d.names, proj: d.proj };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* in-memory still works */
  }
  return next;
}

function save(dash: Dashboard): void {
  store.write(dash);
}

function isWidgetId(id: unknown): id is WidgetId {
  return typeof id === 'string' && (WIDGET_IDS as string[]).includes(id);
}

function isDashboard(d: unknown): d is Dashboard {
  if (!d || typeof d !== 'object') return false;
  const o = d as Record<string, unknown>;
  if (!Array.isArray(o.pages)) return false;
  for (const p of o.pages) {
    if (!Array.isArray(p)) return false;
    for (const w of p) if (!isWidgetId(w)) return false;
  }
  if (o.sizes !== undefined) {
    if (!o.sizes || typeof o.sizes !== 'object') return false;
    for (const [k, v] of Object.entries(o.sizes as Record<string, unknown>)) {
      if (!isWidgetId(k)) return false;
      if (v !== 'quick' && v !== 'full') return false;
    }
  }
  return true;
}

export function getDashboard(): Dashboard {
  const d = load();
  return { pages: d.pages.map((p) => [...p]), sizes: { ...d.sizes }, names: d.names ? [...d.names] : undefined, proj: d.proj ? [...d.proj] : undefined };
}

export function sizeOf(dash: Dashboard, id: WidgetId): WidgetSize {
  return dash.sizes[id] ?? 'quick';
}

export function setSize(id: WidgetId, size: WidgetSize): void {
  const d = load();
  save({ pages: d.pages, sizes: { ...d.sizes, [id]: size }, names: d.names, proj: d.proj });
}

/* Remove a widget from its page. Empty pages stay (dots keep their place)
   until Remove page is used — the mockup's dRm8. */
export function removeWidget(page: number, id: WidgetId): void {
  const d = load();
  const pages = d.pages.map((p) => [...p]);
  if (!pages[page]) return;
  pages[page] = pages[page].filter((w) => w !== id);
  save({ pages, sizes: { ...d.sizes }, names: d.names, proj: d.proj });
}

/* Add a widget to a page (no duplicates anywhere — one home per widget). */
export function addWidget(page: number, id: WidgetId): void {
  const d = load();
  const pages = d.pages.map((p) => [...p]);
  if (pages.flat().includes(id)) return;
  while (pages.length <= page) pages.push([]);
  pages[page] = [...pages[page], id];
  save({ pages, sizes: { ...d.sizes }, names: d.names, proj: d.proj });
}

/* Move a widget: within a page (reorder) or across pages. The mockup has no
   drag — remove + add only — so this is the new piece, same store. */
export function moveWidget(fromPage: number, fromIdx: number, toPage: number, toIdx: number): void {
  const d = load();
  const pages = d.pages.map((p) => [...p]);
  if (!pages[fromPage] || fromIdx < 0 || fromIdx >= pages[fromPage].length) return;
  while (pages.length <= toPage) pages.push([]);
  const [w] = pages[fromPage].splice(fromIdx, 1);
  const clamped = Math.max(0, Math.min(toIdx, pages[toPage].length));
  pages[toPage].splice(clamped, 0, w);
  save({ pages, sizes: { ...d.sizes }, names: d.names, proj: d.proj });
}

export function addPage(): number {
  const d = load();
  const pages = [...d.pages.map((p) => [...p]), []];
  save({ pages, sizes: { ...d.sizes }, names: d.names, proj: d.proj });
  return pages.length - 1;
}

export function removePage(page: number): void {
  const d = load();
  if (d.pages.length <= 1) return;
  const pages = d.pages.map((p) => [...p]);
  pages.splice(page, 1);
  const names = d.names ? [...d.names] : undefined;
  names?.splice(page, 1);
  const proj = d.proj ? [...d.proj] : undefined;
  proj?.splice(page, 1);
  save({ pages, sizes: { ...d.sizes }, names, proj });
}

/** Page names as shown: the user's name, else the seeded default, else
 *  "Page N". */
export function consolePageNames(): string[] {
  const d = load();
  return d.pages.map((_, i) => String(d.names?.[i] ?? '').trim() || CONSOLE_PAGE_NAMES[i] || 'Page ' + (i + 1));
}

export function renameConsolePage(page: number, name: string): void {
  const d = load();
  const names = d.pages.map((_, i) => d.names?.[i] ?? '');
  names[page] = name.trim().slice(0, 24);
  save({ pages: d.pages.map((p) => [...p]), sizes: { ...d.sizes }, names, proj: d.proj });
}

/* Undo: a deep copy of the store taken before a delete; the toast's Undo
   writes it back. Same shape as snapshotTasks / snapshotLibrary. */
export function snapshotDash(): Dashboard {
  return store.snapshot();
}

export function restoreDash(s: Dashboard): void {
  const d = dropRetired(s);
  save(isDashboard(d) ? d : s);
}

/** The Console page index that shows this project, or -1. */
export function projectPageIndex(id: string): number {
  const d = load();
  return (d.proj ?? []).findIndex((p, i) => p === id && i < d.pages.length);
}

/** Pin a project: the whole project becomes its own Console page, named
 *  after it. Returns its page index. */
export function addProjectPage(id: string, name: string): number {
  const at = projectPageIndex(id);
  if (at >= 0) return at;
  const d = load();
  const pages = [...d.pages.map((p) => [...p]), []];
  const names = pages.map((_, i) => d.names?.[i] ?? '');
  names[pages.length - 1] = name.trim().slice(0, 24);
  const proj = pages.map((_, i) => d.proj?.[i] ?? '');
  proj[pages.length - 1] = id;
  save({ pages, sizes: { ...d.sizes }, names, proj });
  return pages.length - 1;
}

/** The project shown on a Console page, if that page is a project page. */
export function projectOnPage(page: number): string {
  return load().proj?.[page] ?? '';
}
