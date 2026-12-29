/* Card plumbing, ported line for line from the approved mock
 * (public/mock-menus.html, "Card plumbing: pages, height, open/close, swipe").
 *
 * A card holds pages (`.pg[data-pg=…]`), one showing. Going to a page slides
 * it in from the right while the card eases its height; back reverses it; a
 * swipe right on a sub-page goes back; a swipe in the dismiss direction closes
 * the card. Everything here works on the DOM directly, as the mock does, so a
 * finger never waits on a React render. React renders the pages' contents;
 * each page's `className="pg"` and `hidden` are given once and never change as
 * props, so React leaves the classes and attribute this file toggles alone. */

export interface CardOpts {
  dismiss: 'down' | 'up';
  close: (swiped: boolean, dy: number) => void;
  /** A selector for the scroller whose end the card follows past (brain card). */
  scroller?: string;
  fixH?: (name: string, pg: HTMLElement) => number;
  onPage?: (name: string) => void;
  onReset?: () => void;
  /** The card moves itself on a dismiss swipe (the brain card, Dec 29): the
   *  swipe hands it the distance travelled toward dismiss (px, ≥ 0, from
   *  `grab()`'s starting offset) every move, and the distance and speed
   *  (px/s, + toward dismiss) on release. Without it the card fades as it
   *  follows and closes past a threshold (the + card). */
  follow?: {
    grab: () => number;
    move: (d: number) => void;
    release: (d: number, v: number) => void;
  };
}

export class Card {
  el: HTMLElement;
  stack: string[] = ['main'];
  opts: CardOpts;
  _t = 0;
  _r = 0;
  _inr = 0;
  private off: () => void;

  constructor(el: HTMLElement, opts: CardOpts) {
    this.el = el;
    this.opts = opts;
    this.off = bindSwipe(this);
  }
  destroy() {
    this.off();
  }
  page(n: string): HTMLElement | null {
    return this.el.querySelector(`.pg[data-pg="${n}"]`);
  }
  cur(): string {
    return this.stack[this.stack.length - 1];
  }
  swap(from: string, to: string, dir: number) {
    const el = this.el;
    const a = this.page(from);
    const b = this.page(to);
    if (!a || !b) return;
    const h0 = el.offsetHeight;
    el.style.height = h0 + 'px';
    b.hidden = false;
    b.style.transition = 'none';
    b.style.transform = 'translateX(' + (dir > 0 ? '100%' : '-30%') + ')';
    b.style.opacity = '0';
    b.classList.add('cur');
    a.classList.remove('cur');
    this.opts.onPage?.(to);
    let h1 = b.offsetHeight + (el.offsetHeight - el.clientHeight);
    if (this.opts.fixH && to !== 'main') {
      h1 = this.opts.fixH(to, b);
      b.style.height = h1 + 'px';
    }
    void b.offsetWidth;
    b.style.transition = '';
    b.style.transform = 'none';
    b.style.opacity = '1';
    a.style.transform = 'translateX(' + (dir > 0 ? '-30%' : '100%') + ')';
    a.style.opacity = '0';
    el.style.height = h1 + 'px';
    window.clearTimeout(this._t);
    this._t = window.setTimeout(() => {
      a.hidden = true;
      a.style.transform = '';
      a.style.opacity = '';
      el.style.height = '';
      if (this.opts.fixH && to !== 'main') el.style.height = h1 + 'px';
    }, 320);
  }
  go(n: string) {
    const f = this.cur();
    if (f === n) return;
    this.stack.push(n);
    this.swap(f, n, 1);
  }
  back() {
    if (this.stack.length < 2) return;
    const f = this.stack.pop()!;
    this.swap(f, this.cur(), -1);
  }
  reset() {
    this.el.querySelectorAll<HTMLElement>('.pg').forEach((p) => {
      const m = p.dataset.pg === 'main';
      p.hidden = !m;
      p.classList.toggle('cur', m);
      p.style.transform = '';
      p.style.opacity = '';
      p.style.height = '';
    });
    this.stack = ['main'];
    this.el.style.height = '';
    this.opts.onReset?.();
  }
  isOpen() {
    return this.el.classList.contains('open');
  }
}

/** The bottom strip is the iPhone's home gesture (his rule): never ours. */
const HOME_ZONE = 20;

function bindSwipe(card: Card): () => void {
  const el = card.el;
  type S = {
    sc: HTMLElement | null;
    x: number;
    y: number;
    t: number;
    axis: 'x' | 'y' | null;
    id: number;
    dx: number;
    dy: number;
    list: Element | null;
    vl: Element | null;
    js?: boolean;
    st0?: number;
    smp?: [number, number][];
    edge?: boolean;
    pg?: HTMLElement | null;
    base?: number;
  };
  let s: S | null = null;
  const down = (e: PointerEvent) => {
    if (!card.isOpen()) return;
    if (card._inr) {
      cancelAnimationFrame(card._inr);
      card._inr = 0;
    }
    const t = e.target as Element;
    if (t.closest('input[type=range]')) return;
    if (e.clientY > window.innerHeight - HOME_ZONE) return;
    s = {
      sc: card.opts.scroller ? (t.closest(card.opts.scroller) as HTMLElement | null) : null,
      x: e.clientX,
      y: e.clientY,
      t: Date.now(),
      axis: null,
      id: e.pointerId,
      dx: 0,
      dy: 0,
      list: t.closest('.tabs,.list,.pers,.pg[data-pg=main]'),
      vl: t.closest('.list,.pg[data-pg=main]'),
    };
  };
  const move = (e: PointerEvent) => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (
        s.axis === 'x' &&
        (card.stack.length < 2 || dx < 0 || (s.list && (s.list.classList.contains('pers') || s.list.classList.contains('tabs'))))
      ) {
        s = null;
        return;
      }
      if (s.axis === 'y' && s.sc && s.sc.scrollHeight > s.sc.clientHeight + 1) {
        s.js = true;
        s.st0 = s.sc.scrollTop;
        s.smp = [];
        /* The card only follows when the gesture starts with the page already at its end, so a fling never closes it by accident. */
        const m0 = s.sc.scrollHeight - s.sc.clientHeight;
        s.edge = card.opts.dismiss === 'up' ? s.st0 >= m0 - 1 : s.st0 <= 1;
      } else if (s.axis === 'y') {
        const want = card.opts.dismiss;
        if (s.vl && s.vl.classList.contains('scrolls')) {
          s = null;
          return;
        }
        if ((want === 'down' && dy < 0) || (want === 'up' && dy > 0)) {
          s = null;
          return;
        }
      }
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* capture unavailable */
      }
      if (s.axis === 'y') {
        el.classList.add('drag');
        if (card.opts.follow) {
          s.base = card.opts.follow.grab();
          s.smp = s.smp ?? [];
        }
      } else {
        s.pg = card.page(card.cur());
        if (s.pg) s.pg.style.transition = 'none';
      }
    }
    if (s.js && s.sc) {
      /* Scroll the page with the finger; only past its end does the card follow, to be swiped away. */
      const sc = s.sc;
      const mx = sc.scrollHeight - sc.clientHeight;
      let w = (s.st0 ?? 0) - dy;
      let ov = 0;
      if (w < 0) {
        ov = w;
        w = 0;
      } else if (w > mx) {
        ov = w - mx;
        w = mx;
      }
      sc.scrollTop = w;
      const tv = !s.edge ? 0 : card.opts.dismiss === 'up' ? -Math.max(0, ov) : Math.max(0, -ov);
      s.dy = tv;
      if (card.opts.follow) card.opts.follow.move((s.base ?? 0) + Math.abs(tv));
      else {
        el.style.transform = tv ? 'translateY(' + tv + 'px)' : '';
        el.style.opacity = tv ? String(Math.max(0.35, 1 - Math.abs(tv) / 320)) : '';
      }
      const now = Date.now();
      s.smp!.push([now, e.clientY]);
      while (s.smp!.length > 2 && now - s.smp![0][0] > 100) s.smp!.shift();
    } else if (s.axis === 'y') {
      const v = card.opts.dismiss === 'down' ? Math.max(0, dy) : Math.min(0, dy);
      s.dy = v;
      if (card.opts.follow) {
        card.opts.follow.move((s.base ?? 0) + Math.abs(v));
        const now = Date.now();
        s.smp!.push([now, e.clientY]);
        while (s.smp!.length > 2 && now - s.smp![0][0] > 100) s.smp!.shift();
      } else {
        el.style.transform = 'translateY(' + v + 'px)';
        el.style.opacity = String(Math.max(0.35, 1 - Math.abs(v) / 320));
      }
    } else if (s.pg) {
      s.dx = Math.max(0, dx);
      s.pg.style.transform = 'translateX(' + s.dx + 'px)';
    }
    e.preventDefault();
  };
  const end = (e: PointerEvent) => {
    if (!s || e.pointerId !== s.id) return;
    const st = s;
    s = null;
    if (!st.axis) return;
    const dt = Math.max(1, Date.now() - st.t);
    const fl = card.opts.follow;
    if (fl && st.axis === 'y' && (st.dy || st.base)) {
      /* Release speed over the finger's last ~100ms, toward dismiss in px/s
         (a finger that stopped before lifting has none). */
      el.classList.remove('drag');
      const a = st.smp?.[0];
      const z = st.smp?.[st.smp.length - 1];
      const fresh = z && Date.now() - z[0] < 60;
      const fv = a && z && z[0] > a[0] && fresh ? (z[1] - a[1]) / (z[0] - a[0]) : 0;
      const toward = card.opts.dismiss === 'up' ? -fv : fv;
      fl.release((st.base ?? 0) + Math.abs(st.dy), Math.max(-6000, Math.min(6000, toward * 1000)));
      return;
    }
    if (st.js && st.sc) {
      el.classList.remove('drag');
      const a = st.smp![0];
      const z = st.smp![st.smp!.length - 1];
      const fv = a && z && z[0] > a[0] ? (z[1] - a[1]) / (z[0] - a[0]) : 0;
      if (Math.abs(st.dy) > 70 || (Math.abs(fv) > 0.5 && Math.abs(st.dy) > 24)) {
        el.style.transform = '';
        el.style.opacity = '';
        card.opts.close(true, st.dy);
        return;
      }
      el.style.transform = '';
      el.style.opacity = '';
      if (!st.dy && Math.abs(fv) > 0.15) {
        /* glide to a stop, never past the edge */
        const sc2 = st.sc;
        let pos = sc2.scrollTop;
        let vel = -fv;
        let last = performance.now();
        const step = (t: number) => {
          const d = t - last;
          last = t;
          pos += vel * d;
          const m2 = sc2.scrollHeight - sc2.clientHeight;
          if (pos <= 0 || pos >= m2) {
            sc2.scrollTop = Math.max(0, Math.min(m2, pos));
            card._inr = 0;
            return;
          }
          sc2.scrollTop = pos;
          vel *= Math.pow(0.95, d / 16);
          card._inr = Math.abs(vel) > 0.02 ? requestAnimationFrame(step) : 0;
        };
        card._inr = requestAnimationFrame(step);
      }
    } else if (st.axis === 'y') {
      el.classList.remove('drag');
      const fast = Math.abs(st.dy) / dt > 0.5;
      el.style.transform = '';
      el.style.opacity = '';
      if (Math.abs(st.dy) > 70 || (fast && Math.abs(st.dy) > 24)) card.opts.close(true, st.dy);
    } else if (st.pg) {
      st.pg.style.transition = '';
      st.pg.style.transform = '';
      if (st.dx > 80 || (st.dx / dt > 0.5 && st.dx > 24)) card.back();
    }
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
  };
}

/** Taps inside a menu that must not take the keyboard down (his rule: the
 *  keyboard stays up while + and its pages are open). On iOS a tap on a button
 *  blurs the field when the tap ends; cancelling the touchend stops that blur
 *  (and the synthetic mouse events), and the tap is delivered as a click. A
 *  touch that travelled is a scroll or swipe and is left alone; taps on a field
 *  (a search box) or a slider keep their default. */
export function keepKeyboard(el: HTMLElement): () => void {
  let at: { x: number; y: number } | null = null;
  const start = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    at = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  };
  const end = (e: TouchEvent) => {
    const a = at;
    at = null;
    if (!a) return;
    const t = e.changedTouches[0];
    if (Math.abs(t.clientX - a.x) + Math.abs(t.clientY - a.y) > 10) return;
    const target = e.target as Element | null;
    if (!target || target.closest('input, textarea, select')) return;
    const hit = target.closest('button, [role="button"], [data-tap]') as HTMLElement | null;
    if (!hit || !el.contains(hit)) return;
    const ae = document.activeElement;
    if (!(ae instanceof HTMLTextAreaElement || ae instanceof HTMLInputElement)) return;
    e.preventDefault();
    hit.click();
  };
  el.addEventListener('touchstart', start, { passive: true });
  el.addEventListener('touchend', end, { passive: false });
  return () => {
    el.removeEventListener('touchstart', start);
    el.removeEventListener('touchend', end);
  };
}
