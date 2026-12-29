/* The iPhone status-bar strip under the "Eumae ▾" dim (Dec 29, his ask: the
 * whole screen outside the card is one shade).
 *
 * As a home-screen app the page has no apple-mobile-web-app-status-bar-style,
 * so iOS uses "default": the status bar is its own opaque strip ABOVE the web
 * view (env(safe-area-inset-top) is 0 there), painted by iOS in the page's
 * colour. No layer of ours can reach under it. "black-translucent" would let
 * content draw there but always paints the time/battery white — invisible on
 * the light theme — so it is not used. Instead the strip's colour is handed to
 * iOS each frame: a theme-color meta plus the root background, both set to the
 * page colour seen through the same tint at the same opacity as the scrim.
 * At rest shut both go back exactly as they were (the meta is removed again:
 * the page never had one). */

let saved: { html: string; body: string } | null = null;
let meta: HTMLMetaElement | null = null;

const rgba = (s: string): [number, number, number, number] => {
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) return [0, 0, 0, 0];
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [p[0] || 0, p[1] || 0, p[2] || 0, p.length > 3 ? p[3] : 1];
};

/** The colour of the page under the dim: `o` is the scrim's opacity (0..1). */
export function dimmedPageColour(o: number): string {
  const root = document.documentElement;
  const bodyEl = document.body;
  /* The page colour as the stylesheet has it, not as we last set it. */
  const prevB = bodyEl.style.backgroundColor;
  bodyEl.style.backgroundColor = '';
  const base = rgba(getComputedStyle(bodyEl).backgroundColor);
  bodyEl.style.backgroundColor = prevB;
  /* The tint is the scrim's own (--sh-tint), read off the scrim when it is there. */
  const sc = document.querySelector<HTMLElement>('.mnScrim');
  const tint = rgba(sc ? getComputedStyle(sc).backgroundColor : getComputedStyle(root).getPropertyValue('--sh-tint'));
  const a = Math.max(0, Math.min(1, o)) * tint[3];
  const mix = (i: number) => Math.round(base[i] * (1 - a) + tint[i] * a);
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

/** Tint the status-bar strip to match a scrim at opacity `o`; null puts it back. */
export function tintStatus(o: number | null): void {
  const root = document.documentElement;
  const bodyEl = document.body;
  if (o == null || o <= 0) {
    if (saved) {
      root.style.backgroundColor = '';
      if (saved.html) root.style.background = saved.html;
      bodyEl.style.backgroundColor = saved.body;
      saved = null;
    }
    if (meta) {
      meta.remove();
      meta = null;
    }
    return;
  }
  if (!saved) saved = { html: root.style.background, body: bodyEl.style.backgroundColor };
  const c = dimmedPageColour(o);
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = c;
  root.style.backgroundColor = c;
  bodyEl.style.backgroundColor = c;
}
