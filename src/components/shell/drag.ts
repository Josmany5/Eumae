/* One finger, one gesture: the shell's drag helper.
 *
 * Every swipe in the new shell (menu, rail, sheet, shortcut bar, a page's
 * left-edge back) is the same shape: press, decide once the finger has moved
 * past a small slop whether this gesture is ours, follow the finger by writing
 * a transform straight onto the element (no React render per frame — the chat
 * underneath can be long), then settle on release from distance and speed.
 *
 * While a drag is live `#app` carries `shDragging`, which turns the shell's
 * transitions off so the element tracks the finger exactly; on release the
 * class comes off first, so whatever the caller sets next animates. A drag
 * that went live swallows the click the browser fires after it. */

export interface DragHooks {
  /** Once the finger passes the slop: is this ours? false lets the browser keep it. */
  decide?: (dx: number, dy: number) => boolean;
  move: (dx: number, dy: number) => void;
  /** v is px per ms on each axis, from the last move. */
  end: (dx: number, dy: number, vx: number, vy: number, cancelled: boolean) => void;
  /** Pressed and released without moving. */
  tap?: () => void;
}

const SLOP = 8;

function swallowNextClick() {
  const kill = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', kill, { capture: true, once: true });
  /* If no click follows (pointercancel), take the trap down again. */
  window.setTimeout(() => window.removeEventListener('click', kill, { capture: true }), 400);
}

export function startDrag(e: { pointerId: number; clientX: number; clientY: number }, h: DragHooks): void {
  const id = e.pointerId;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let live = false;
  let lt = performance.now();
  let lx = x0;
  let ly = y0;
  let vx = 0;
  let vy = 0;
  const app = document.getElementById('app');

  const stop = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
  };
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    const dx = ev.clientX - x0;
    const dy = ev.clientY - y0;
    if (!live) {
      if (Math.hypot(dx, dy) < SLOP) return;
      if (h.decide && !h.decide(dx, dy)) {
        stop();
        return;
      }
      live = true;
      app?.classList.add('shDragging');
    }
    const now = performance.now();
    const dt = Math.max(1, now - lt);
    vx = (ev.clientX - lx) / dt;
    vy = (ev.clientY - ly) / dt;
    lt = now;
    lx = ev.clientX;
    ly = ev.clientY;
    h.move(dx, dy);
  };
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    stop();
    const cancelled = ev.type === 'pointercancel';
    if (live) {
      app?.classList.remove('shDragging');
      if (!cancelled) swallowNextClick();
      h.end(ev.clientX - x0, ev.clientY - y0, vx, vy, cancelled);
    } else if (!cancelled) {
      h.tap?.();
    }
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** True when the press landed somewhere that owns horizontal movement itself:
 *  a field (text selection, caret), or anything that scrolls sideways (a code
 *  block, a table, a chip row). The chat swipes leave those alone. */
export function ownsSideways(target: EventTarget | null, stopAt: Element | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== stopAt) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    if ((el as HTMLElement).isContentEditable) return true;
    if (el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

export const isWide = () => typeof window !== 'undefined' && window.matchMedia('(min-width:900px)').matches;
export const reducedMotion = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce');
