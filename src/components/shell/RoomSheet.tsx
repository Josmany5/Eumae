import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { NavContext, useNav, type Nav } from '../../nav';
import { PAGES, pageTitle } from '../../pages';
import ErrorBoundary from './ErrorBoundary';
import { roomOf, SH_ICONS, type RoomKey } from './rooms';
import { startDrag, isWide, bindTouch, scrollerOf, atTop, touchHeld, type TouchGesture } from './drag';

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

/** A rail or shortcut room as a bottom sheet. Opens half up; drag the top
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
    const t = window.setTimeout(() => setKept(null), 360);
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

  const settle = (h: SheetHeight | 'closed') => {
    flushSync(() => {
      if (h === 'closed') onClose();
      else setHeight(h);
    });
    if (sheet.current) sheet.current.style.transform = '';
  };

  /* The finger's path for a drag that starts at `from`, shared by the top
     strip (pointer) and the body (touch). */
  const follow = (from: SheetHeight) => {
    const el = sheet.current!;
    const H = el.offsetHeight;
    const vh = window.innerHeight;
    const halfY = Math.max(0, H - vh * 0.55);
    const startY = from === 'full' ? 0 : halfY;
    return {
      move: (_dx: number, dy: number) => {
        const y = Math.max(0, startY + dy);
        el.style.transform = `translate3d(0,${y}px,0)`;
      },
      end: (_dx: number, dy: number, _vx: number, vy: number, cancelled: boolean) => {
        if (cancelled) return settle(from);
        const y = Math.max(0, startY + dy);
        let to: SheetHeight | 'closed';
        if (vy > 0.6) to = from === 'full' && y < halfY ? 'half' : 'closed';
        else if (vy < -0.6) to = 'full';
        else to = y < halfY / 2 ? 'full' : y < halfY + (H - halfY) * 0.35 ? 'half' : 'closed';
        settle(to);
      },
    };
  };

  const fromHead = (e: React.PointerEvent) => {
    if (e.button > 0 || isWide()) return;
    if ((e.target as Element).closest('button')) return;
    if (!sheet.current) return;
    startDrag(e, {
      decide: (dx, dy) => Math.abs(dy) > Math.abs(dx),
      ...follow(height),
      tap: () => setHeight(height === 'half' ? 'full' : 'half'),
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
    return { maybe: (dx, dy) => mine(dx, dy, 1), decide: (dx, dy) => mine(dx, dy, 1.2), ...follow(height) };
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
      <div className={`shSscrim${open ? ' open' : ''}`} onClick={onClose} />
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
              {top ? (
                <button className="shIconBtn shSback" onClick={back} aria-label="Back">
                  {SH_ICONS.back}
                </button>
              ) : null}
              <h2 className="shStitle">{title}</h2>
              <button className="shIconBtn shSclose" onClick={onClose} aria-label="Close">
                {SH_ICONS.x}
              </button>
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
