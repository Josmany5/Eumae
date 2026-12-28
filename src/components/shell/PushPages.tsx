import { useRef } from 'react';
import { PAGES, pageTitle } from '../../pages';
import ErrorBoundary from './ErrorBoundary';
import { SH_ICONS } from './rooms';
import { startDrag, clamp, MOVE_MS } from './drag';

export interface PushedPage {
  page: string;
  arg?: unknown;
}

interface PushPagesProps {
  stack: PushedPage[];
  /** True while the top page is sliding away (the shell pops it after). */
  leaving: boolean;
  onBack: () => void;
  /** The top page was swiped away by hand: pop it with no second animation. */
  onSwipedBack: () => void;
}

/* The shell's one duration (shell.css --sh-dur). */
const SLIDE_MS = MOVE_MS;

/** Full-screen pages from the menu, iOS push style: each slides in from the
 *  right over what's behind it, with a back arrow. A swipe from the left edge
 *  takes the page with your finger and lets it go on release. Pages under the
 *  top one stay mounted, so going back finds them as you left them. */
export default function PushPages({ stack, leaving, onBack, onSwipedBack }: PushPagesProps) {
  const topRef = useRef<HTMLElement>(null);
  const last = stack.length - 1;

  const fromEdge = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    const el = topRef.current;
    if (!el) return;
    const w = el.offsetWidth || window.innerWidth;
    startDrag(e, {
      decide: (dx, dy) => dx > 0 && Math.abs(dx) > Math.abs(dy),
      move: (dx) => {
        el.style.transform = `translate3d(${clamp(dx, 0, w)}px,0,0)`;
      },
      end: (dx, _dy, vx, _vy, cancelled) => {
        if (!cancelled && (dx > w * 0.35 || vx > 0.5)) {
          el.style.transform = 'translate3d(100%,0,0)';
          window.setTimeout(() => {
            onSwipedBack();
            el.style.transform = '';
          }, SLIDE_MS);
        } else {
          el.style.transform = '';
        }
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
            key={`${i}:${p.page}:${typeof p.arg === 'string' || typeof p.arg === 'number' ? p.arg : ''}`}
            ref={isTop ? topRef : undefined}
            className={'shPage' + (isTop && leaving ? ' leaving' : '') + (isTop ? ' top' : ' under')}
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

export { SLIDE_MS };
