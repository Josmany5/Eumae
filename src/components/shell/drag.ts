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

/* ── Moving (Dec 27) ──
 * While any shell surface travels — a finger drag, or the 300ms slide that
 * follows a release or a tap — html carries `shMoving`. shell.css uses it to
 * swap frosted-glass bars for solid ones (iOS Safari re-blurs them every frame
 * under a moving layer: the flicker) and to promote the moving layers only for
 * as long as they move. It sits on html, not #app, so a React render of #app's
 * class list can't wipe it mid-slide. */

/** The shell's one duration, in ms (shell.css --sh-dur). */
export const MOVE_MS = 300;
const SURFACES = '.shMenu, .shRail, .shChat, .shSheet, .shBar, .shPage';
let movingTimer = 0;
let movingEnd: ((e: TransitionEvent) => void) | null = null;

const clearMovingWatch = () => {
  if (movingTimer) window.clearTimeout(movingTimer);
  movingTimer = 0;
  if (movingEnd) document.removeEventListener('transitionend', movingEnd, true);
  movingEnd = null;
};

/** A drag went live: mark the shell as moving until it settles. */
export function beginMoving(): void {
  if (typeof document === 'undefined') return;
  clearMovingWatch();
  document.documentElement.classList.add('shMoving');
}

/** Something is about to slide (a release, a tap that opens or closes): keep
 *  `shMoving` until a shell surface's transform transition ends, or the
 *  fallback timer fires if none runs (reduced motion, nothing changed). */
export function settleMoving(ms = MOVE_MS + 120): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  clearMovingWatch();
  html.classList.add('shMoving');
  const done = () => {
    clearMovingWatch();
    html.classList.remove('shMoving');
  };
  movingEnd = (e: TransitionEvent) => {
    if (e.propertyName !== 'transform') return;
    if (e.target instanceof Element && e.target.matches(SURFACES)) done();
  };
  document.addEventListener('transitionend', movingEnd, true);
  movingTimer = window.setTimeout(done, ms);
}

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
      beginMoving();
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
      settleMoving();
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

/* ── Touch gestures (iPhone) ──
 *
 * On iOS a vertical swipe over anything that scrolls belongs to the browser:
 * with `touch-action: pan-y` it claims the move and fires pointercancel, so
 * pointer events can't take a swipe up on the chat or a swipe down on a
 * sheet. Touch events can — a non-passive touchmove that calls preventDefault
 * before the browser has started scrolling keeps the move for us.
 *
 * So every finger gesture over a scrollable area goes through here. The rule
 * is scroll-then-gesture, like iOS sheets: a gesture says up front, from where
 * the content sits when the finger lands, which direction could be its own
 * (`maybe`). Moves in that direction are held back from the browser from the
 * very first pixel (iOS decides on the first touchmove whether it scrolls);
 * moves any other way are left alone, so the content scrolls. Past the slop
 * the gesture decides for good (`decide`). */

export interface TouchGesture {
  /** Before the slop: could this move become ours? True holds it back from the browser. */
  maybe?: (dx: number, dy: number) => boolean;
  /** Past the slop: is it ours? false hands the rest of the touch to the browser. */
  decide: (dx: number, dy: number) => boolean;
  move: (dx: number, dy: number) => void;
  end: (dx: number, dy: number, vx: number, vy: number, cancelled: boolean) => void;
}

/** A press elsewhere owns the finger right now (the dashboard's hold-to-drag).
 *  Gestures that haven't gone live yet step aside while it's set. */
export const touchHeld = { on: false };

/** iOS's home-indicator strip: a touch that starts here is the system's. */
export const HOME_ZONE = 20;

/** Binds `begin` to touches on `el`. `begin` runs on touchstart and returns the
 *  gesture this touch could be, or null. Returns the unbind function. */
export function bindTouch(el: HTMLElement, begin: (e: TouchEvent) => TouchGesture | null): () => void {
  let g: TouchGesture | null = null;
  let id = -1;
  let x0 = 0;
  let y0 = 0;
  let live = false;
  let lt = 0;
  let lx = 0;
  let ly = 0;
  let vx = 0;
  let vy = 0;
  const app = () => document.getElementById('app');
  const find = (list: TouchList) => {
    for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
    return null;
  };
  const finish = (cancelled: boolean, t: Touch | null) => {
    const was = g;
    g = null;
    if (!was || !live) return;
    live = false;
    app()?.classList.remove('shDragging');
    settleMoving();
    if (!cancelled) swallowNextClick();
    was.end((t?.clientX ?? lx) - x0, (t?.clientY ?? ly) - y0, vx, vy, cancelled);
  };
  const onStart = (e: TouchEvent) => {
    if (g) {
      /* A second finger: let go of what we had. */
      finish(true, null);
      return;
    }
    if (e.touches.length > 1) return;
    const t = e.changedTouches[0];
    g = begin(e);
    if (!g) return;
    id = t.identifier;
    x0 = lx = t.clientX;
    y0 = ly = t.clientY;
    lt = performance.now();
    vx = vy = 0;
    live = false;
  };
  const onMove = (e: TouchEvent) => {
    if (!g) return;
    const t = find(e.changedTouches);
    if (!t) return;
    const dx = t.clientX - x0;
    const dy = t.clientY - y0;
    if (!live) {
      if (touchHeld.on) {
        g = null;
        return;
      }
      if (Math.hypot(dx, dy) < SLOP) {
        if (e.cancelable && g.maybe?.(dx, dy)) e.preventDefault();
        return;
      }
      if (!g.decide(dx, dy)) {
        g = null;
        return;
      }
      live = true;
      app()?.classList.add('shDragging');
      beginMoving();
    }
    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    const dt = Math.max(1, now - lt);
    vx = (t.clientX - lx) / dt;
    vy = (t.clientY - ly) / dt;
    lt = now;
    lx = t.clientX;
    ly = t.clientY;
    g.move(dx, dy);
  };
  const onEnd = (e: TouchEvent) => {
    if (!g) return;
    const t = find(e.changedTouches);
    if (!t) return;
    if (!live) {
      g = null;
      return;
    }
    finish(e.type === 'touchcancel', t);
  };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd);
  el.addEventListener('touchcancel', onEnd);
  return () => {
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
    el.removeEventListener('touchcancel', onEnd);
  };
}

/** The nearest element between `target` and `stopAt` (inclusive) that scrolls
 *  vertically right now, or null. */
export function scrollerOf(target: EventTarget | null, stopAt: Element | null): HTMLElement | null {
  let el = target instanceof Element ? target : null;
  while (el) {
    if (el.scrollHeight > el.clientHeight + 1) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') return el as HTMLElement;
    }
    if (el === stopAt) break;
    el = el.parentElement;
  }
  return null;
}
export const atTop = (el: HTMLElement | null) => !el || el.scrollTop <= 1;
export const atBottom = (el: HTMLElement | null) => !el || el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
