import { useLayoutEffect, useRef, useState } from 'react';
import { PAGES, pageTitle } from '../../pages';
import ErrorBoundary from './ErrorBoundary';
import { SH_ICONS } from './rooms';
import { startDrag, reducedMotion } from './drag';
import { Spring, SPRING_PAGE, project, toPxS } from './spring';

export interface PushedPage {
  page: string;
  arg?: unknown;
}

interface PushPagesProps {
  stack: PushedPage[];
  /** True while the top page should leave (the shell pops it when told). */
  leaving: boolean;
  onBack: () => void;
  /** The top page is off screen (swiped away, or back's spring finished): pop it. */
  onSwipedBack: () => void;
}

/** The corner radius a page wears while it moves, about an iPhone's own
 *  screen corner. It eases to square over the last few px as it lands. */
const MOVING_RADIUS = 40;
const RADIUS_RAMP = 24;

const keyOf = (p: PushedPage, i: number) =>
  `${i}:${p.page}:${typeof p.arg === 'string' || typeof p.arg === 'number' ? p.arg : ''}`;

/** Full-screen pages from the menu, iOS push style: each springs in from the
 *  right over what's behind it, with a back arrow. A swipe from the left edge
 *  takes the page with your finger (and catches one still moving); on release
 *  it springs away or back by where the release would coast to. Pages under
 *  the top one stay mounted, so going back finds them as you left them. */
export default function PushPages({ stack, leaving, onBack, onSwipedBack }: PushPagesProps) {
  const topRef = useRef<HTMLElement>(null);
  const [spring] = useState(() => new Spring());
  const last = stack.length - 1;
  const topKey = last >= 0 ? keyOf(stack[last], last) : '';
  const width = () => topRef.current?.offsetWidth || window.innerWidth;

  /** The page the spring is moving (the top page when it started). */
  const moving = useRef<HTMLElement | null>(null);
  /** The moving page at x px from its resting place. */
  const draw = (x: number) => {
    const el = moving.current;
    if (!el) return;
    const q = Math.max(0, x);
    const r = MOVING_RADIUS * Math.min(1, q / RADIUS_RAMP);
    el.style.transform = `translate3d(${q.toFixed(2)}px,0,0)`;
    el.style.borderRadius = r > 0.5 ? `${r.toFixed(1)}px 0 0 ${r.toFixed(1)}px` : '';
  };
  const clear = () => moving.current?.removeAttribute('style');
  /** Point the spring at the top page; a page it was moving lands where it rests. */
  const aim = () => {
    if (moving.current && moving.current !== topRef.current) {
      spring.stop();
      clear();
    }
    moving.current = topRef.current;
  };
  const away = (from: number, v: number) => {
    aim();
    spring.start(from, width(), v, SPRING_PAGE, {
      frame: draw,
      /* Off screen: pop it, and leave it drawn off screen until React
         removes it. Clearing its inline transform here (as this used to)
         put the page back at rest, full screen, for the frame or two before
         the pop committed: the "shutter" on every back (Dec 28, his
         recording). It is unmounted with the pop, so nothing to clear. */
      rest: () => {
        const el = moving.current;
        if (el) el.style.visibility = 'hidden';
        onSwipedBack();
      },
    });
  };
  const home = (from: number, v: number) => {
    aim();
    spring.start(from, 0, v, SPRING_PAGE, { frame: draw, rest: clear });
  };

  /* A page that wasn't on the stack before springs in. The restored stack at
     boot doesn't, nor does a page revealed by going back. */
  const seen = useRef<Set<string>>(new Set(stack.map(keyOf)));
  useLayoutEffect(() => {
    const keys = new Set(stack.map(keyOf));
    const fresh = topKey && !seen.current.has(topKey);
    seen.current = keys;
    if (!fresh || reducedMotion()) return;
    home(width(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topKey]);

  /* A page hidden off screen by `away` is normally gone with the pop. Should
     React keep the same element anyway (the same page pushed again in the
     same batch), show it at rest rather than leave it hidden. */
  useLayoutEffect(() => {
    const el = moving.current;
    if (el && el.isConnected && !spring.running && el.style.visibility === 'hidden') clear();
  });

  /* Back (the arrow, Escape): spring away from wherever it is, then pop. */
  useLayoutEffect(() => {
    if (!leaving) return;
    if (!topRef.current) return onSwipedBack();
    const run = spring.running;
    away(run ? spring.value : 0, run ? Math.max(0, spring.velocity) : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  const fromEdge = (e: React.PointerEvent) => {
    if (e.button > 0 || leaving) return;
    const el = topRef.current;
    if (!el) return;
    const w = width();
    const caught = spring.running && moving.current === el;
    const base = caught ? spring.stop() : 0;
    let shown = base;
    startDrag(e, {
      decide: (dx, dy) => Math.abs(dx) > Math.abs(dy),
      move: (dx) => {
        shown = Math.min(w, Math.max(0, base + dx));
        draw(shown);
      },
      end: (_dx, _dy, vx, _vy, cancelled) => {
        const v = toPxS(vx);
        if (!cancelled && project(shown, v) > w / 2) away(shown, v);
        else home(shown, v);
      },
      abort: () => {
        if (caught) home(base, 0);
      },
    });
  };

  return (
    <>
      {stack.map((p, i) => {
        const def = PAGES[p.page];
        const isTop = i === last;
        return (
          <section
            key={keyOf(p, i)}
            ref={isTop ? topRef : undefined}
            className={'shPage' + (isTop ? ' top' : ' under')}
            aria-label={pageTitle(p.page, p.arg)}
            aria-hidden={!isTop}
          >
            <div className="shPtop">
              <button className="shIconBtn" onClick={onBack} aria-label="Back">
                {SH_ICONS.back}
              </button>
              <h2 className="shPtitle">{pageTitle(p.page, p.arg)}</h2>
            </div>
            <div className="pageWrap">
              <div className="pageBody">
                <ErrorBoundary>
                  {def ? <def.page arg={p.arg} /> : <div className="empty">No page named &ldquo;{p.page}&rdquo;.</div>}
                </ErrorBoundary>
              </div>
            </div>
            {isTop ? <div className="shEdge" onPointerDown={fromEdge} aria-hidden="true" /> : null}
          </section>
        );
      })}
    </>
  );
}
