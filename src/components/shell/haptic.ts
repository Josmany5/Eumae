/* The snap tick (Dec 27): one light haptic when a panel lands fully open or
 * closed after a swipe or a tap.
 *
 * iPhone: Safari 18 gives a web page no vibration API, but it does play the
 * system's light haptic when a native switch (`<input type="checkbox" switch>`)
 * toggles. So a hidden one is made, clicked through its label, and removed —
 * outside body, display:none, never focused, never seen. Android: the
 * Vibration API, 8ms. Desktop: nothing happens.
 *
 * Settings → Accessibility → Haptics writes html[data-haptics="off"]. */

let last = 0;

export function haptic(): void {
  if (typeof document === 'undefined') return;
  if (document.documentElement.dataset.haptics === 'off') return;
  /* Two panels landing together tick once. */
  const now = performance.now();
  if (now - last < 80) return;
  last = now;
  try {
    navigator.vibrate?.(8);
  } catch {
    /* Not allowed here: fine. */
  }
  if (!window.matchMedia?.('(pointer: coarse)').matches) return;
  const focused = document.activeElement;
  try {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    /* Its click stays its own: nothing on the page hears it. */
    label.addEventListener('click', (e) => e.stopPropagation());
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch {
    /* No switch support: no tick. */
  }
  /* Never take focus from the composer (the keyboard would drop). */
  if (focused instanceof HTMLElement && document.activeElement !== focused) focused.focus({ preventScroll: true });
}
