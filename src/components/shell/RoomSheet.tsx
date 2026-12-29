import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { NavContext, useNav, type Nav } from '../../nav';
import { PAGES, pageTitle } from '../../pages';
import ErrorBoundary from './ErrorBoundary';
import { roomOf, SH_ICONS, type RoomKey } from './rooms';
import { startDrag, isWide, bindTouch, scrollerOf, atTop, touchHeld, reducedMotion, type TouchGesture } from './drag';
import { Spring, SPRING_PAGE, SPRING_CLOSE, project, toPxS } from './spring';
import { haptic } from './haptic';

export type SheetHeight = 'half' | 'full';

export interface SheetPage {
  page: string;
  arg?: unknown;
}

interface RoomSheetProps {
  /** The room up, or null when the sheet is put away. */
  room: RoomKey | null;
  height: SheetHeight;
  setHeight: (h: SheetHeight) => void;
  /** Pages opened inside the sheet (a project from Projects, a note from
   *  Notes). Capped by the shell. */
  stack: SheetPage[];
  go: (page: string, arg?: unknown) => void;
  back: () => void;
  onClose: () => void;
}

/** A rail or shortcut room as a bottom sheet. Opens full screen (Dec 26); drag the top
 *  (or the body, scroll-then-gesture) to full height or down to put it away. Inside is the room's existing page,
 *  untouched — with its own add and edit controls, which stay usable at full
 *  height. A wide screen shows the same sheet as a panel on the right. */
export default function RoomSheet({ room, height, setHeight, stack, go, back, onClose }: RoomSheetProps) {
  const nav = useNav();
  const sheet = useRef<HTMLElement>(null);
  /* While it slides away the last room stays drawn, so it doesn't blank
     mid-slide; once it is out of sight it unmounts. */
  const [kept, setKept] = useState<RoomKey | null>(room);
  useEffect(() => {
    if (room) {
      setKept(room);
      return;
    }
    const t = window.setTimeout(() => setKept(null), 700);
    return () => window.clearTimeout(t);
  }, [room]);
  const key = room ?? kept;
  const def = key ? roomOf(key) : null;
  const top = stack.length ? stack[stack.length - 1] : null;
  const topDef = top ? PAGES[top.page] : undefined;
  const open = !!room;

  /* Pages inside the sheet move inside the sheet: go pushes here, back pops
     here, and "back to chat" closes it. Everything else is the shell's. */
  const inner = useMemo<Nav>(
    () => ({
      ...nav,
      go,
      back: () => (stack.length ? back() : onClose()),
      depth: stack.length,
      goTab: (t) => {
        if (t === 'chat') onClose();
      },
    }),
    [nav, go, back, onClose, stack.length],
  );

  /* Scroll back to the top when the room changes. */
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.scrollTo?.(0, 0);
  }, [key, stack.length]);

  /* ── Springs (Dec 27) ──
     The sheet moves on a spring (spring.ts): opened from the rail or the bar
     it springs up from below; swiped down it leaves at the finger's speed;
     a finger can catch it mid-way. State flips when the outcome is decided
     and inline styles carry the motion until it rests on the class's own
     spot. A wide screen's side panel keeps its CSS slide. */
  const [spring] = useState(() => new Spring());
  const driven = useRef<string | null>(null);
  const scrim = useRef<HTMLDivElement>(null);
  type Stop = SheetHeight | 'closed';
  const sheetH = () => sheet.current?.offsetHeight || window.innerHeight;
  const yOf = (h: Stop) => (h === 'full' ? 0 : h === 'half' ? Math.max(0, sheetH() - window.innerHeight * 0.55) : sheetH() + 30);
  const draw = (y: number) => {
    const el = sheet.current;
    if (!el) return;
    const q = Math.max(0, y);
    el.style.transform = `translate3d(0,${q.toFixed(2)}px,0)`;
    el.style.visibility = 'visible';
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, Math.min(1, 1 - q / sheetH())));
  };
  const clear = () => {
    sheet.current?.removeAttribute('style');
    scrim.current?.removeAttribute('style');
  };
  const run = (to: Stop, from: number, v: number) => {
    spring.start(from, yOf(to), v, to === 'closed' ? SPRING_CLOSE : SPRING_PAGE, {
      frame: draw,
      arrive: to === 'closed' ? haptic : undefined,
      rest: clear,
    });
  };
  const stopOf = (): Stop => (room ? height : 'closed');
  const settle = (to: Stop, y: number, v: number) => {
    if (reducedMotion()) {
      spring.stop();
      flushSync(() => (to === 'closed' ? onClose() : setHeight(to)));
      clear();
      return;
    }
    run(to, y, v);
    if (to !== stopOf()) {
      driven.current = to;
      flushSync(() => (to === 'closed' ? onClose() : setHeight(to)));
    }
  };
  /* Opened (or put away) any other way — a rail item, a bar tile, the dim,
     Escape: the same spring, from wherever the sheet is. It has no × (his
     rule, Dec 28: "they slide, so that's how it should close"): a swipe
     down on the top or on the body scrolled to the top puts it away. */
  const stop = stopOf();
  const seen = useRef<Stop>(stop);
  useLayoutEffect(() => {
    const before = seen.current;
    if (before === stop) return;
    seen.current = stop;
    const was = driven.current === stop;
    driven.current = null;
    if (was || reducedMotion() || isWide()) return;
    const running = spring.running;
    run(stop, running ? spring.value : yOf(before), running ? spring.velocity : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop]);

  /* The finger's path for a drag, shared by the top strip (pointer) and the
     body (touch). A sheet still moving is caught where it is. */
  const follow = () => {
    const from = stopOf();
    const caught = spring.running;
    const startY = caught ? spring.stop() : yOf(from);
    const H = sheetH();
    let y = startY;
    return {
      move: (_dx: number, dy: number) => {
        /* Above full it barely gives: a third of the finger, at most 24px. */
        const raw = startY + dy;
        y = raw < 0 ? -Math.min(24, -raw / 3) : raw;
        const el = sheet.current;
        if (!el) return;
        el.style.transform = `translate3d(0,${y.toFixed(2)}px,0)`;
        el.style.visibility = 'visible';
        if (scrim.current) scrim.current.style.opacity = String(Math.max(0, Math.min(1, 1 - y / H)));
      },
      end: (_dx: number, _dy: number, _vx: number, vy: number, cancelled: boolean) => {
        const v = toPxS(vy);
        if (cancelled) return settle(from, y, v);
        /* Rooms open full screen and close straight down (his call, Dec 26):
           no half stop on the way. Half up, a swipe up still raises it. A
           sheet is nearly the screen's height, so it goes once the release
           would coast past a third of it (the same line as before, now
           with the finger's speed counted in). */
        const p = project(y, v);
        settle(p > H * 0.3 ? 'closed' : 'full', y, v);
      },
      abort: () => {
        if (caught) settle(from, startY, 0);
      },
    };
  };

  const fromHead = (e: React.PointerEvent) => {
    if (e.button > 0 || isWide()) return;
    if ((e.target as Element).closest('button')) return;
    if (!sheet.current) return;
    startDrag(e, {
      decide: (dx, dy) => Math.abs(dy) > Math.abs(dx),
      ...follow(),
    });
  };

  /* The body follows the same rule as iOS sheets: scroll first, then the
     sheet. Half up, a swipe up anywhere raises it to full. With the content
     scrolled to the top, a swipe down drags the sheet down (to half, or away
     by distance and speed). Otherwise the content scrolls. Sideways moves
     are never ours (the dashboard's paging), nor is a held widget being
     dragged to a new spot. */
  const bodyGesture = (e: TouchEvent): TouchGesture | null => {
    if (!room || isWide() || touchHeld.on || !sheet.current) return null;
    const sc = scrollerOf(e.target, body.current);
    const up = height === 'half';
    const down = atTop(sc);
    if (!up && !down) return null;
    const mine = (dx: number, dy: number, k: number) => Math.abs(dy) > Math.abs(dx) * k && ((dy < 0 && up) || (dy > 0 && down));
    return { maybe: (dx, dy) => mine(dx, dy, 1), decide: (dx, dy) => mine(dx, dy, 1.2), ...follow() };
  };
  const bodyRef = useRef(bodyGesture);
  bodyRef.current = bodyGesture;
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    return bindTouch(el, (e) => bodyRef.current(e));
  }, []);

  const title = top ? pageTitle(top.page, top.arg) : def?.title ?? '';

  return (
    <>
      <div ref={scrim} className={`shSscrim${open ? ' open' : ''}`} onClick={onClose} />
      <section
        ref={sheet}
        className={`shSheet ${open ? height : 'closed'}`}
        aria-hidden={!open}
        aria-label={def?.title}
        role="dialog"
      >
        <div className="shSinner">
          <div className="shShead" onPointerDown={fromHead}>
            <div className="shHandle" aria-hidden="true" />
            <div className="shStrow">
              {/* A page opened inside the sheet keeps its back arrow. */}
              {top ? (
                <button className="shIconBtn shSback" onClick={back} aria-label="Back">
                  {SH_ICONS.back}
                </button>
              ) : null}
              <h2 className="shStitle">{title}</h2>
            </div>
          </div>
          <div className="shSbody" ref={body}>
            {def ? (
              <NavContext.Provider value={inner}>
                <ErrorBoundary>
                  {top ? (
                    <div className="pageWrap">
                      <div className="pageBody">
                        {topDef ? <topDef.page arg={top.arg} /> : <div className="empty">No page named &ldquo;{top.page}&rdquo;.</div>}
                      </div>
                    </div>
                  ) : def.kind === 'screen' ? (
                    <div className="shScreen">
                      <def.body />
                    </div>
                  ) : (
                    <div className="pageWrap">
                      <div className="pageBody">
                        <def.body />
                      </div>
                    </div>
                  )}
                </ErrorBoundary>
              </NavContext.Provider>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
