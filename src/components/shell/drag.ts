/* One finger, one gesture: the shell's drag helper.
 *
 * Every swipe in the new shell (the chat card, rail, sheet, shortcut bar, a page's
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
  /** The press ended without ever becoming this drag (a tap, or not ours). */
  abort?: () => void;
}

const SLOP = 8;

/* ── Moving (Dec 27) ──
 * While any shell surface travels — a finger drag, or the spring that follows
 * a release or a tap — html carries `shMoving`. shell.css uses it to swap
 * frosted-glass bars for solid ones (iOS Safari re-blurs them every frame
 * under a moving layer: the flicker) and to promote the moving layers only for
 * as long as they move. It sits on html, not #app, so a React render of #app's
 * class list can't wipe it mid-slide.
 *
 * Springs (spring.ts) hold it for exactly as long as they run (holdMoving /
 * releaseMoving) and also put `shSpring` on html, which turns the shell's CSS
 * transitions off while script draws the motion. A CSS fallback slide (a wide
 * screen's side sheet, anything a spring doesn't drive) still ends on its
 * transitionend or the timer. */

/** The CSS fallback duration, in ms (shell.css --sh-dur). */
export const MOVE_MS = 300;
const SURFACES = '.shRail, .shChat, .shSheet, .shBar, .shPage';
let movingTimer = 0;
let movingEnd: ((e: TransitionEvent) => void) | null = null;
let holds = 0;

const clearMovingWatch = () => {
  if (movingTimer) window.clearTimeout(movingTimer);
  movingTimer = 0;
  if (movingEnd) document.removeEventListener('transitionend', movingEnd, true);
  movingEnd = null;
};
const dragLive = () => !!document.getElementById('app')?.classList.contains('shDragging');
/** Take `shMoving` off unless a spring or a finger still moves something. */
const maybeStill = () => {
  if (holds > 0 || dragLive() || movingTimer) return;
  document.documentElement.classList.remove('shMoving');
};

/** A drag went live: mark the shell as moving until it settles. */
export function beginMoving(): void {
  if (typeof document === 'undefined') return;
  clearMovingWatch();
  document.documentElement.classList.add('shMoving');
}

/** A spring started: moving (and script-driven) until releaseMoving. */
export function holdMoving(): void {
  if (typeof document === 'undefined') return;
  holds++;
  document.documentElement.classList.add('shMoving', 'shSpring');
}
export function releaseMoving(): void {
  if (typeof document === 'undefined') return;
  holds = Math.max(0, holds - 1);
  if (holds > 0) return;
  document.documentElement.classList.remove('shSpring');
  maybeStill();
}

/** Something is about to move (a release, a tap that opens or closes): keep
 *  `shMoving` until a shell surface's transform transition ends, or the
 *  fallback timer fires if none runs (a spring holds it on its own). */
export function settleMoving(ms = MOVE_MS + 120): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  clearMovingWatch();
  html.classList.add('shMoving');
  const done = () => {
    clearMovingWatch();
    maybeStill();
  };
  movingEnd = (e: TransitionEvent) => {
    if (e.propertyName !== 'transform') return;
    if (e.target instanceof Element && e.target.matches(SURFACES)) done();
  };
  document.addEventListener('transitionend', movingEnd, true);
  movingTimer = window.setTimeout(done, ms);
}

/* ── Release speed ──
 * One move event's speed is noise on a phone (touchmove lands unevenly), so
 * the speed handed to a spring is measured across the last ~80ms of the
 * finger's path, and a finger that stopped before lifting has no speed. */
interface Sample {
  t: number;
  x: number;
  y: number;
}
const WINDOW_MS = 80;
const STILL_MS = 60;
class Tracker {
  private s: Sample[] = [];
  reset(x: number, y: number) {
    this.s = [{ t: performance.now(), x, y }];
  }
  add(x: number, y: number) {
    const t = performance.now();
    this.s.push({ t, x, y });
    while (this.s.length > 2 && t - this.s[0].t > WINDOW_MS) this.s.shift();
  }
  /** px per ms on each axis. */
  velocity(): [number, number] {
    const s = this.s;
    if (s.length < 2) return [0, 0];
    const a = s[0];
    const b = s[s.length - 1];
    if (performance.now() - b.t > STILL_MS) return [0, 0];
    const dt = Math.max(8, b.t - a.t);
    return [(b.x - a.x) / dt, (b.y - a.y) / dt];
  }
}

function swallowNextClick() {
  const off = () => window.removeEventListener('click', kill, { capture: true });
  const kill = (e: Event) => {
    /* Only a click on the page: the haptic tick (haptic.ts) clicks a node
       outside body and must get through. */
    if (!(e.target instanceof Node) || !document.body.contains(e.target)) return;
    off();
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', kill, { capture: true });
  /* If no click follows (a touch that moved, pointercancel), take the trap down again. */
  window.setTimeout(off, 400);
}

export function startDrag(e: { pointerId: number; clientX: number; clientY: number }, h: DragHooks): void {
  const id = e.pointerId;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let live = false;
  const track = new Tracker();
  track.reset(x0, y0);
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
        h.abort?.();
        return;
      }
      live = true;
      app?.classList.add('shDragging');
      beginMoving();
    }
    track.add(ev.clientX, ev.clientY);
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
      const [vx, vy] = track.velocity();
      h.end(ev.clientX - x0, ev.clientY - y0, vx, vy, cancelled);
    } else {
      h.abort?.();
      if (!cancelled) h.tap?.();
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
  /** The touch ended without becoming this gesture (a tap, a scroll, not ours).
   *  A gesture that caught a moving panel on touchstart lets it go on here. */
  abort?: () => void;
}

/** A press elsewhere owns the finger right now (the dashboard's hold-to-drag).
 *  Gestures that haven't gone live yet step aside while it's set. */
export const touchHeld = { on: false };

/** iOS's home-indicator strip: a touch that starts here is the system's. */
export const HOME_ZONE = 20;

/* ── A finger that never says goodbye (Dec 28, his recording: the card came
 * to rest part-way open) ──
 * A gesture used to hear its finger only through `el`'s own listeners, as the
 * events bubbled up. Three ways that goes quiet on an iPhone: the node the
 * finger landed on is re-rendered away mid-drag (a detached node's events
 * never bubble), something under the finger stops propagation, or the page
 * loses the touch outright (an app switch, a system sheet, the notification
 * shade) with no touchend at all. Then the gesture stayed live and the panel
 * sat wherever the finger last was. So, while a touch is ours, it is also
 * heard on the node it landed on (events always reach that node) and on the
 * window (capture), each event handled once; a new touch that no longer
 * carries ours ends ours; and `cancelGestures()` ends every live one (App
 * calls it when the page is hidden or loses focus). A cancelled panel springs
 * to its nearest end. */
const liveGestures = new Set<() => void>();
/** End every touch gesture still in progress, as cancelled. */
export function cancelGestures(): void {
  for (const end of Array.from(liveGestures)) end();
}
/** True while a finger is down on a shell surface as a (possible) gesture. */
export const fingerDown = () => liveGestures.size > 0 || dragLive();

/** Binds `begin` to touches on `el`. `begin` runs on touchstart and returns the
 *  gesture this touch could be, or null. Returns the unbind function. */
export function bindTouch(el: HTMLElement, begin: (e: TouchEvent) => TouchGesture | null): () => void {
  let g: TouchGesture | null = null;
  let id = -1;
  let x0 = 0;
  let y0 = 0;
  let live = false;
  let lx = 0;
  let ly = 0;
  const track = new Tracker();
  const app = () => document.getElementById('app');
  const find = (list: TouchList) => {
    for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
    return null;
  };
  /* The node the finger landed on, heard directly while the touch is ours. */
  let tgt: EventTarget | null = null;
  let seen: Event | null = null;
  const unhook = () => {
    if (tgt && tgt !== el) {
      tgt.removeEventListener('touchmove', onMoveAny as EventListener);
      tgt.removeEventListener('touchend', onEndAny as EventListener);
      tgt.removeEventListener('touchcancel', onEndAny as EventListener);
    }
    tgt = null;
    window.removeEventListener('touchend', onEndAny, true);
    window.removeEventListener('touchcancel', onEndAny, true);
    window.removeEventListener('touchstart', onOther, true);
    liveGestures.delete(cancelThis);
  };
  /** Let go of a touch that never became the gesture. */
  const drop = () => {
    const was = g;
    g = null;
    unhook();
    was?.abort?.();
  };
  const finish = (cancelled: boolean, t: Touch | null) => {
    const was = g;
    if (!was) return;
    if (!live) return drop();
    g = null;
    unhook();
    live = false;
    app()?.classList.remove('shDragging');
    settleMoving();
    if (!cancelled) swallowNextClick();
    if (t) track.add(t.clientX, t.clientY);
    const [vx, vy] = track.velocity();
    was.end((t?.clientX ?? lx) - x0, (t?.clientY ?? ly) - y0, vx, vy, cancelled);
  };
  const cancelThis = () => finish(true, null);
  /* Any new touch on the page: if ours is no longer among the fingers down,
     its end was lost; a second finger alongside ours ends ours too. */
  const onOther = (e: TouchEvent) => {
    if (!g || e.changedTouches[0]?.identifier === id) return;
    finish(true, null);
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
    track.reset(x0, y0);
    live = false;
    tgt = e.target;
    if (tgt && tgt !== el) {
      tgt.addEventListener('touchmove', onMoveAny as EventListener, { passive: false });
      tgt.addEventListener('touchend', onEndAny as EventListener);
      tgt.addEventListener('touchcancel', onEndAny as EventListener);
    }
    window.addEventListener('touchend', onEndAny, true);
    window.addEventListener('touchcancel', onEndAny, true);
    window.addEventListener('touchstart', onOther, true);
    liveGestures.add(cancelThis);
  };
  /* Each event once, whichever listener hears it first. */
  const onMoveAny = (e: TouchEvent) => {
    if (seen === e) return;
    seen = e;
    onMove(e);
  };
  const onEndAny = (e: TouchEvent) => {
    if (seen === e) return;
    seen = e;
    onEnd(e);
  };
  const onMove = (e: TouchEvent) => {
    if (!g) return;
    const t = find(e.changedTouches);
    if (!t) return;
    const dx = t.clientX - x0;
    const dy = t.clientY - y0;
    if (!live) {
      if (touchHeld.on) return drop();
      if (Math.hypot(dx, dy) < SLOP) {
        if (e.cancelable && g.maybe?.(dx, dy)) e.preventDefault();
        return;
      }
      if (!g.decide(dx, dy)) return drop();
      live = true;
      app()?.classList.add('shDragging');
      beginMoving();
    }
    if (e.cancelable) e.preventDefault();
    track.add(t.clientX, t.clientY);
    lx = t.clientX;
    ly = t.clientY;
    g.move(dx, dy);
  };
  const onEnd = (e: TouchEvent) => {
    if (!g) return;
    const t = find(e.changedTouches);
    if (!t) return;
    finish(e.type === 'touchcancel', t);
  };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMoveAny, { passive: false });
  el.addEventListener('touchend', onEndAny);
  el.addEventListener('touchcancel', onEndAny);
  return () => {
    unhook();
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMoveAny);
    el.removeEventListener('touchend', onEndAny);
    el.removeEventListener('touchcancel', onEndAny);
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
