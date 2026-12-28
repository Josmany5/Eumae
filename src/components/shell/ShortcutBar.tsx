import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ROOMS, SH_ICONS, type RoomKey } from './rooms';
import { clamp, bindTouch, scrollerOf, atTop, reducedMotion, settleMoving } from './drag';

/** Lets the chat drive the panel with a finger: a swipe up on the chat body
 *  (once it's scrolled to the bottom). `lift` is how far the finger has
 *  raised the panel from put-away, in px — it follows 1:1, past the rail and
 *  on up to full screen. */
export interface BarCtl {
  drag: (lift: number) => void;
  release: (lift: number, vy: number, cancelled: boolean) => void;
}

/** What the panel can open besides the rooms: the menu's own pages that
 *  aren't rooms already (his ask, Dec 26: everything the drawer lists, once). */
export type BarExtra = 'events' | 'search' | 'office' | 'settings';

interface ShortcutBarProps {
  ctl?: MutableRefObject<BarCtl | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  active: RoomKey | null;
  onPick: (key: RoomKey) => void;
  onExtra: (key: BarExtra) => void;
}

type Level = 'closed' | 'rail' | 'full';

interface Tile {
  id: string;
  label: string;
  icon: ReactNode;
  tint: string;
  room?: RoomKey;
  extra?: BarExtra;
}

/* Tile colors as in his mock 52; icon + label only (no subtitles, Dec 26). */
const TINT: Record<string, string> = {
  desk: '#8b7cf6',
  today: '#f0a647',
  tasks: '#2fb8b0',
  cal: '#e5637f',
  notes: '#e8b93c',
  goals: '#4fc06f',
  projects: '#4f8ff0',
  flows: '#c46ee0',
  events: '#f07a4f',
  search: '#5aa7c9',
  office: '#7c84f6',
  settings: '#7d8596',
};

const TILES: Tile[] = [
  ...ROOMS.map((r) => ({ id: r.key, label: r.label, icon: r.icon, tint: TINT[r.key], room: r.key })),
  { id: 'events', label: 'Events', icon: SH_ICONS.events, tint: TINT.events, extra: 'events' as const },
  { id: 'search', label: 'Search', icon: SH_ICONS.search, tint: TINT.search, extra: 'search' as const },
  { id: 'office', label: 'Office', icon: SH_ICONS.office, tint: TINT.office, extra: 'office' as const },
  { id: 'settings', label: 'Settings', icon: SH_ICONS.settings, tint: TINT.settings, extra: 'settings' as const },
];

/* The dim is the theme's tint (shell.css --sh-tint-bar) at these opacities. */
const SCRIM_RAIL = 0.7;
const SCRIM_FULL = 1;
const FLICK = 0.5;

/** The shortcut panel (his feedback, Dec 26). Nothing shows at rest; there is
 *  no handle. It has two stops, both flush from the screen's bottom edge over
 *  the composer, the chat dimmed behind:
 *
 *  - the rail: a short panel holding one sideways-scrolling row of app tiles,
 *    like a dock;
 *  - full screen: an app grid (4 across on a phone) of every room and page.
 *
 *  A swipe up on the chat (once it's at the bottom) raises it to the rail —
 *  or further, to full, if the finger keeps going. On the panel or the dim
 *  area: up from the rail goes full, down from full goes back to the rail,
 *  down from the rail puts it away (scroll-then-gesture: a grid that has
 *  scrolled scrolls back to the top first). It follows the finger throughout
 *  and snaps by distance and speed. Never the screen's bottom edge itself: on
 *  an iPhone that's the system's home gesture (the chat checks HOME_ZONE).
 *
 *  Geometry: the panel is a full-viewport box slid down by a translate —
 *  `y` px from the top. Put away is y = H, the rail is y = H − R, full is 0. */
export default function ShortcutBar({ ctl, open, setOpen, active, onPick, onExtra }: ShortcutBarProps) {
  const bar = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const railRow = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const railH = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const level: Level = !open ? 'closed' : full ? 'full' : 'rail';

  /* Put away from outside (Escape, a page, toChat): next time starts at the rail. */
  useEffect(() => {
    if (!open) setFull(false);
  }, [open]);

  const H = () => bar.current?.offsetHeight || window.innerHeight;
  const R = () => railH.current?.offsetHeight || 150;
  const yOf = (l: Level) => (l === 'closed' ? H() : l === 'rail' ? H() - R() : 0);

  /** Draw the panel at y (no React render per frame). */
  const draw = (y: number) => {
    const el = bar.current;
    if (!el) return;
    const h = H();
    const r = R();
    y = clamp(y, 0, h);
    const lift = h - y;
    /* 0 → 1 from put-away to the rail, then 0 → 1 from the rail to full. */
    const up = clamp(lift / r, 0, 1);
    const t = clamp((lift - r) / Math.max(1, h - r), 0, 1);
    /* The grid fades in over the first half of the climb past the rail. */
    const g = clamp(t / 0.5, 0, 1);
    if (reducedMotion()) {
      /* Nothing travels: it fades in at the rail, and the rail and grid trade
         places in a fade. */
      el.style.transform = g > 0.5 ? 'none' : `translate3d(0,${h - r}px,0)`;
      el.style.opacity = String(up);
    } else {
      el.style.transform = `translate3d(0,${y}px,0)`;
    }
    el.style.setProperty('--t', String(t));
    if (railRow.current) railRow.current.style.opacity = String(1 - g);
    if (grid.current) grid.current.style.opacity = String(g);
    if (scrim.current) scrim.current.style.opacity = String(up * SCRIM_RAIL + t * (SCRIM_FULL - SCRIM_RAIL));
  };
  const clearDraw = () => {
    for (const el of [bar.current, scrim.current, railRow.current, grid.current]) el?.removeAttribute('style');
  };

  const land = (l: Level) => {
    settleMoving();
    flushSync(() => {
      setFull(l === 'full');
      setOpen(l !== 'closed');
    });
    clearDraw();
  };

  /** Where a release at y with speed vy (px/ms, + is down) lands: a flick goes
   *  to the next stop its way; otherwise the nearest stop. */
  const snap = (y: number, vy: number): Level => {
    const stops: [Level, number][] = [
      ['full', 0],
      ['rail', H() - R()],
      ['closed', H()],
    ];
    if (Math.abs(vy) > FLICK) {
      const ahead = stops.filter(([, s]) => (vy > 0 ? s > y + 4 : s < y - 4));
      if (ahead.length) {
        ahead.sort((a, b) => Math.abs(a[1] - y) - Math.abs(b[1] - y));
        return ahead[0][0];
      }
    }
    return stops.reduce((best, s) => (Math.abs(s[1] - y) < Math.abs(best[1] - y) ? s : best))[0];
  };

  if (ctl)
    ctl.current = {
      drag: (lift) => draw(H() - lift),
      release: (lift, vy, cancelled) => land(cancelled ? 'closed' : snap(H() - lift, vy)),
    };

  /* Vertical drags on the panel and on the dim area. Touch events, so iOS
     doesn't take the move as a scroll (drag.ts says why). */
  const live = useRef({ level, draw, land, snap, yOf });
  live.current = { level, draw, land, snap, yOf };
  useEffect(() => {
    const vert = (fromPanel: boolean) => (e: TouchEvent) => {
      const L = live.current;
      const from = L.level;
      if (from === 'closed') return null;
      /* Full: only down, and only once the grid under the finger is at its top. */
      const upOk = from === 'rail';
      const downOk = from === 'rail' || !fromPanel || atTop(scrollerOf(e.target, bar.current));
      const ok = (dx: number, dy: number) => Math.abs(dy) > Math.abs(dx) && ((dy < 0 && upOk) || (dy > 0 && downOk));
      const y0 = L.yOf(from);
      return {
        maybe: (dx: number, dy: number) => Math.abs(dy) >= Math.abs(dx) && ((dy < 0 && upOk) || (dy > 0 && downOk)),
        decide: ok,
        move: (_dx: number, dy: number) => L.draw(y0 + dy),
        end: (_dx: number, dy: number, _vx: number, vy: number, cancelled: boolean) =>
          L.land(cancelled ? from : L.snap(y0 + dy, vy)),
      };
    };
    const offs: (() => void)[] = [];
    if (bar.current) offs.push(bindTouch(bar.current, vert(true)));
    if (scrim.current) offs.push(bindTouch(scrim.current, vert(false)));
    return () => offs.forEach((f) => f());
  }, []);

  const pick = (t: Tile) => (t.room ? onPick(t.room) : t.extra && onExtra(t.extra));
  const tile = (t: Tile, on: boolean, cls: string) => (
    <button
      key={t.id}
      className={cls + (t.room && active === t.room ? ' active' : '')}
      onClick={() => pick(t)}
      tabIndex={on ? 0 : -1}
      data-tile={t.id}
    >
      <span className="shAbox" style={{ background: t.tint }}>
        {t.icon}
      </span>
      <span className="shAlbl">{t.label}</span>
    </button>
  );

  return (
    <>
      <div
        ref={scrim}
        className={'shBarScrim' + (open ? ' open' : '') + (full ? ' full' : '')}
        aria-hidden="true"
        onClick={() => setOpen(false)}
      />
      <div
        ref={bar}
        className={'shBar' + (open ? ' open' : '') + (full ? ' full' : '')}
        role="dialog"
        aria-label="Apps"
        aria-hidden={!open}
        data-level={level}
      >
        <div ref={railH} className="shBarRailH" aria-hidden="true" />
        <button
          className="shBarHead"
          aria-label={full ? 'Show fewer apps' : 'Show all apps'}
          tabIndex={open ? 0 : -1}
          onClick={() => land(full ? 'rail' : 'full')}
        >
          <i />
        </button>
        <div className="shBarBody">
          <div ref={railRow} className="shDock" aria-hidden={level !== 'rail'}>
            {TILES.map((t) => tile(t, level === 'rail', 'shApp'))}
          </div>
          <div ref={grid} className="shGrid" aria-hidden={level !== 'full'}>
            {TILES.map((t) => tile(t, level === 'full', 'shApp'))}
          </div>
        </div>
      </div>
    </>
  );
}
