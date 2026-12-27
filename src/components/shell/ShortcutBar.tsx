import { useEffect, useRef, type MutableRefObject } from 'react';
import { flushSync } from 'react-dom';
import { ROOMS, type RoomKey } from './rooms';
import { clamp, bindTouch, scrollerOf, atTop, reducedMotion } from './drag';

/** Lets the chat drive the panel with a finger: a swipe up on the chat body
 *  (once it's scrolled to the bottom). */
export interface BarCtl {
  /** 0 = put away, 1 = fully up. */
  follow: (p: number) => void;
  settle: (open: boolean) => void;
  /** The panel's open height in px: a finger that travels this far has
   *  brought it all the way up (1:1). */
  height: () => number;
}

interface ShortcutBarProps {
  ctl?: MutableRefObject<BarCtl | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  active: RoomKey | null;
  onPick: (key: RoomKey) => void;
}

/* One line under each room's name, and its tile color, as in his mock 52. */
const ROW: Record<RoomKey, { sub: string; tint: string }> = {
  desk: { sub: 'What Eumae is working on', tint: '#8b7cf6' },
  today: { sub: 'Your day at a glance', tint: '#f0a647' },
  tasks: { sub: "To-dos and what's due", tint: '#2fb8b0' },
  cal: { sub: 'Your schedule and events', tint: '#e5637f' },
  notes: { sub: 'Notes and saved ideas', tint: '#e8b93c' },
  goals: { sub: "What you're working toward", tint: '#4fc06f' },
  projects: { sub: 'Your projects and where they stand', tint: '#4f8ff0' },
  flows: { sub: 'Routines and habits', tint: '#c46ee0' },
};

const SCRIM_MAX = 0.5;

/** The shortcut panel (mock 52, Dec 26): a full-width panel that rises flush
 *  from the screen's bottom edge over the composer, with the chat dimmed
 *  behind it. Nothing shows at rest; there is no handle.
 *
 *  Its door is a swipe up anywhere on the chat once it is scrolled to the
 *  bottom (the chat drives that through `ctl`, and the panel follows the
 *  finger 1:1). Never the screen's bottom edge itself: on an iPhone that is
 *  the system's home gesture. A swipe down on the panel (once its list is at
 *  the top) or on the dim area, or a tap on the dim area, puts it away. Same
 *  items as the rail; tapping one opens its room sheet. */
export default function ShortcutBar({ ctl, open, setOpen, active, onPick }: ShortcutBarProps) {
  const bar = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);

  const height = () => bar.current?.offsetHeight || 480;

  const follow = (p: number) => {
    const el = bar.current;
    if (!el) return;
    if (reducedMotion()) {
      el.style.transform = 'none';
      el.style.opacity = String(p);
    } else {
      el.style.transform = `translate3d(0,${(1 - p) * 100}%,0)`;
    }
    if (scrim.current) scrim.current.style.opacity = String(p * SCRIM_MAX);
  };
  /* The state lands first (flushSync), then the finger's inline position is
     dropped, so the panel animates from where the finger left it. */
  const settle = (to: boolean) => {
    flushSync(() => setOpen(to));
    bar.current?.removeAttribute('style');
    scrim.current?.removeAttribute('style');
  };

  if (ctl) ctl.current = { follow, settle, height };

  /* Swipe down to close, on the panel (scroll-then-gesture: a list that has
     scrolled scrolls back first) or on the dim area. Touch events, so iOS
     doesn't take the move as a scroll (drag.ts says why). */
  const live = useRef({ open, follow, settle, height });
  live.current = { open, follow, settle, height };
  useEffect(() => {
    const down = (fromPanel: boolean) => (e: TouchEvent) => {
      const L = live.current;
      if (!L.open) return null;
      const okDown = !fromPanel || atTop(scrollerOf(e.target, bar.current));
      return {
        maybe: (dx: number, dy: number) => okDown && dy > 0 && dy >= Math.abs(dx),
        decide: (dx: number, dy: number) => okDown && dy > 0 && dy > Math.abs(dx),
        move: (_dx: number, dy: number) => L.follow(clamp(1 - dy / L.height(), 0, 1)),
        end: (_dx: number, dy: number, _vx: number, vy: number, cancelled: boolean) =>
          L.settle(cancelled ? true : !(dy > L.height() * 0.3 || vy > 0.5) || vy < -0.3),
      };
    };
    const offs: (() => void)[] = [];
    if (bar.current) offs.push(bindTouch(bar.current, down(true)));
    if (scrim.current) offs.push(bindTouch(scrim.current, down(false)));
    return () => offs.forEach((f) => f());
  }, []);

  return (
    <>
      <div ref={scrim} className={'shBarScrim' + (open ? ' open' : '')} aria-hidden="true" onClick={() => setOpen(false)} />
      <div
        ref={bar}
        className={'shBar' + (open ? ' open' : '')}
        role="dialog"
        aria-label="Shortcuts"
        aria-hidden={!open}
      >
        <div className="shBarHead">
          <i />
          <h2 className="shBarT">Shortcuts</h2>
          <p className="shBarS">Jump to a room</p>
        </div>
        <div className="shList">
          {ROOMS.map((r) => (
            <button
              key={r.key}
              className={'shItem' + (active === r.key ? ' active' : '')}
              onClick={() => onPick(r.key)}
              tabIndex={open ? 0 : -1}
            >
              <span className="shIbox" style={{ background: ROW[r.key].tint }}>
                {r.icon}
              </span>
              <span className="shItxt">
                <span className="shIt">{r.label}</span>
                <span className="shIs">{ROW[r.key].sub}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
