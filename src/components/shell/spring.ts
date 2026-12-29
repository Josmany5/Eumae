/* The shell's spring (Dec 27, his "pro-level swipe" ask).
 *
 * Every panel that moves after a finger lets go — the chat card, the rail, a
 * pushed page, a room sheet, the shortcut panel — settles on this, not on a
 * fixed-length CSS transition. A spring starts from wherever the panel is and
 * from however fast the finger was moving, so a flick finishes fast and a slow
 * drag settles gently, and a finger can catch it again mid-way (stop() hands
 * back where it is and how fast it was going).
 *
 * A damped harmonic oscillator, stepped on requestAnimationFrame in small
 * fixed substeps (semi-implicit Euler, stable at these stiffnesses). Values
 * are in px and velocities in px per second throughout. */

import type { CSSProperties } from 'react';
import { holdMoving, releaseMoving } from './drag';

export interface SpringConfig {
  /** k, in N/m-ish units: higher is snappier. */
  stiffness: number;
  /** Damping ratio ζ: 1 is critically damped (no overshoot), below 1 overshoots a little. */
  damping: number;
  mass?: number;
}

/** The rail opening: a hint of overshoot (≈1%, a pixel on its 92px). */
export const SPRING_OPEN: SpringConfig = { stiffness: 420, damping: 0.84 };
/** The rail closing: no visible bounce. */
export const SPRING_CLOSE: SpringConfig = { stiffness: 480, damping: 0.92 };
/* The chat card (Dec 28), fitted to his reference recording frame by frame
 * at 60fps (Dec 28): let go and the card is home ~12 frames later (≈200ms),
 * quick to start and quicker still to finish, and gone off the right edge
 * in ~8 (it parks a shadow's width past the edge, so the last of its glide
 * happens out of sight). Closing is a touch under critical damping so the
 * landing has no slow tail; its overshoot is a third of a pixel, and the
 * card is clamped at the left edge, so it never shows. */
export const SPRING_CARD_OPEN: SpringConfig = { stiffness: 480, damping: 1 };
export const SPRING_CARD_CLOSE: SpringConfig = { stiffness: 620, damping: 0.86 };
/** Pages and sheets: firm, no bounce against the screen edge. */
export const SPRING_PAGE: SpringConfig = { stiffness: 440, damping: 0.9 };
/** The shortcut panel's stops. */
export const SPRING_BAR: SpringConfig = { stiffness: 450, damping: 0.88 };

/** How far ahead a release is projected to decide where it lands, in seconds. */
export const PROJECT_S = 0.2;
/** Where a release at x moving at v (px/s) would coast to. */
export const project = (x: number, v: number) => x + v * PROJECT_S;
/** Drag helpers report px/ms; springs take px/s. Capped so one noisy sample can't fling. */
export const toPxS = (vPerMs: number) => Math.max(-6000, Math.min(6000, vPerMs * 1000));

/** Past a panel's limit the finger meets resistance: a quarter of the motion at
 *  first, tapering to nothing at `max` px. */
export function rubber(over: number, max = 56): number {
  if (over <= 0) return 0;
  return max * (1 - Math.exp(-over / (max * 4)));
}

export interface SpringRun {
  /** Each frame, with the position to draw. */
  frame: (x: number) => void;
  /** Once, the first time it reaches the target (the snap). */
  arrive?: () => void;
  /** Once, when it has come to rest exactly on the target. */
  rest?: () => void;
  /** Leave the shell's `shMoving` / `shSpring` alone (a menu card over the
   *  chat, which moves no shell surface). */
  still?: boolean;
}

const STEP = 1 / 240;
const REST_X = 0.35;
const REST_V = 6;

export class Spring {
  value = 0;
  velocity = 0;
  target = 0;
  private raf = 0;
  private last = 0;
  private run: SpringRun | null = null;
  private cfg: SpringConfig = SPRING_OPEN;
  private arrived = false;
  private side = 0;
  private held = false;

  get running(): boolean {
    return this.raf !== 0;
  }

  /** Spring from `from` to `to`, starting at velocity `v` (px/s). Draws the
   *  first frame right away, so a caller in a layout effect paints no gap. */
  start(from: number, to: number, v: number, cfg: SpringConfig, run: SpringRun): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.value = from;
    this.velocity = v;
    this.target = to;
    this.cfg = cfg;
    this.run = run;
    this.arrived = false;
    this.side = Math.sign(from - to);
    /* held is true only while a run that marks the shell moving is going. */
    if (this.held && run.still) {
      releaseMoving();
      this.held = false;
    }
    if (!this.held && !run.still) {
      holdMoving();
      this.held = true;
    }
    run.frame(from);
    if (Math.abs(from - to) < REST_X && Math.abs(v) < REST_V) {
      /* Already there: nothing snapped, so no arrival (no haptic). */
      this.arrived = true;
      this.finish();
      return;
    }
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  /** Catch it: stop where it is. Returns the position. */
  stop(): number {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.run = null;
      if (this.held) releaseMoving();
      this.held = false;
    }
    return this.value;
  }

  private tick = (now: number) => {
    const { stiffness: k, damping: z } = this.cfg;
    const m = this.cfg.mass ?? 1;
    const c = 2 * z * Math.sqrt(k * m);
    /* A dropped frame or a background tab must not teleport the panel. */
    let dt = Math.min(0.034, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    while (dt > 0) {
      const h = Math.min(STEP, dt);
      const a = (-k * (this.value - this.target) - c * this.velocity) / m;
      this.velocity += a * h;
      this.value += this.velocity * h;
      dt -= h;
    }
    const off = this.value - this.target;
    if (!this.arrived && (Math.abs(off) < 1 || Math.sign(off) !== this.side)) {
      this.arrived = true;
      this.run?.arrive?.();
    }
    if (Math.abs(off) < REST_X && Math.abs(this.velocity) < REST_V) {
      this.finish();
      return;
    }
    this.run?.frame(this.value);
    this.raf = requestAnimationFrame(this.tick);
  };

  private finish() {
    const run = this.run;
    this.value = this.target;
    this.velocity = 0;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.run = null;
    run?.frame(this.target);
    if (!this.arrived) {
      this.arrived = true;
      run?.arrive?.();
    }
    run?.rest?.();
    if (this.held) releaseMoving();
    this.held = false;
  }
}

/** A row's place in a panel's opening stagger (shell.css .shStag), capped so
 *  the last rows aren't kept waiting. */
export const stag = (i: number) => ({ '--i': Math.min(i, 8) }) as CSSProperties;
