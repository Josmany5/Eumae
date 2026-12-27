import { useRef, type MutableRefObject } from 'react';
import { flushSync } from 'react-dom';
import { ROOMS, type RoomKey } from './rooms';
import { startDrag, clamp } from './drag';

/** Lets the chat drive the bar with a finger: a swipe up on the chat body
 *  (once it's scrolled to the bottom) or a swipe down anywhere on the bar. */
export interface BarCtl {
  /** 0 = put away, 1 = fully up. */
  follow: (p: number) => void;
  settle: (open: boolean) => void;
  height: () => number;
}

interface ShortcutBarProps {
  ctl?: MutableRefObject<BarCtl | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  active: RoomKey | null;
  onPick: (key: RoomKey) => void;
}

/** The shortcut bar: a pull-up row of quick apps just above the composer.
 *
 *  Its doors: the small handle right above the composer (swipe up or tap),
 *  or a swipe up anywhere on the chat once it is scrolled to the bottom (the
 *  chat drives that one through `ctl`). Never the screen's bottom edge: on an
 *  iPhone that is the system's home gesture. Swipe down on the bar (or tap its top) to put it
 *  away. Same items as the rail for now; editing the row comes later, so there
 *  is no long-press here yet. */
export default function ShortcutBar({ ctl, open, setOpen, active, onPick }: ShortcutBarProps) {
  const bar = useRef<HTMLDivElement>(null);

  const follow = (p: number) => {
    const el = bar.current;
    if (!el) return;
    const h = el.offsetHeight || 140;
    el.style.transform = `translate3d(0,${(1 - p) * (h + 8)}px,0)`;
    el.style.opacity = String(p <= 0.001 ? 0 : Math.min(1, 0.35 + p));
  };
  /* The state lands first (flushSync), then the finger's inline position is
     dropped, so the bar animates from where the finger left it. */
  const settle = (to: boolean) => {
    flushSync(() => setOpen(to));
    const el = bar.current;
    if (el) {
      el.style.transform = '';
      el.style.opacity = '';
    }
  };

  if (ctl) ctl.current = { follow, settle, height: () => bar.current?.offsetHeight || 140 };

  const fromGrip = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    startDrag(e, {
      decide: (dx, dy) => dy < 0 && Math.abs(dy) > Math.abs(dx),
      move: (_dx, dy) => follow(clamp(-dy / ((bar.current?.offsetHeight || 140) * 0.9), 0, 1)),
      end: (_dx, dy, _vx, vy, cancelled) => settle(!cancelled && (-dy > 48 || vy < -0.5)),
      tap: () => setOpen(!open),
    });
  };
  const fromHead = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    startDrag(e, {
      decide: (dx, dy) => dy > 0 && Math.abs(dy) > Math.abs(dx),
      move: (_dx, dy) => follow(clamp(1 - dy / (bar.current?.offsetHeight || 140), 0, 1)),
      end: (_dx, dy, _vx, vy, cancelled) => settle(cancelled ? true : !(dy > 40 || vy > 0.5)),
      tap: () => setOpen(false),
    });
  };

  return (
    <>
      <button
        className={'shGrip' + (open ? ' hidden' : '')}
        aria-label="Show shortcuts"
        aria-expanded={open}
        onPointerDown={fromGrip}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen(!open);
          }
        }}
      >
        <i />
      </button>
      <div ref={bar} className={'shBar' + (open ? ' open' : '')} aria-label="Shortcuts" aria-hidden={!open}>
        <div className="shBarHead" onPointerDown={fromHead} role="button" aria-label="Hide shortcuts" tabIndex={open ? 0 : -1}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(false);
            }
          }}
        >
          <i />
        </div>
        <div className="shRow">
          {ROOMS.map((r) => (
            <button key={r.key} className={'shTile' + (active === r.key ? ' active' : '')} onClick={() => onPick(r.key)} tabIndex={open ? 0 : -1}>
              <span className="shTbox">{r.icon}</span>
              <span className="shTl">{r.label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
