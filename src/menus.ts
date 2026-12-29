import { useSyncExternalStore } from 'react';

/* The chat's two menus (Dec 28, his approved mock public/mock-menus.html):
 *   + (plus)   what goes into this message: photos, files, Library, Connectors, Skills
 *   Eumae ▾    how Eumae thinks in this chat (the "brain" card)
 *
 * One of them is open at a time, or neither. The state lives here, not in a
 * component, because three places read it: the composer's +, the title in the
 * top bar, and the scrim that blurs the chat. The open menu is also mirrored
 * on <html> as `mnPlusOpen` / `mnBrainOpen`, the classes the menus' CSS keys on
 * (the mock used the same names on <body>).
 *
 * The brain card's settings that have no home in the app yet are kept here
 * too. Nothing in this file writes to the database: the ones that should last
 * are kept on this device (localStorage, under `eumae:` keys the sync table
 * does not list), the per-chat ones only in memory, like the turn itself. */

export type MenuId = 'plus' | 'brain' | null;

let open: MenuId = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

export function openMenu(m: MenuId): void {
  if (open === m) return;
  open = m;
  const root = document.documentElement.classList;
  /* The + card's close curve must already be in place on the frame the scrim
     starts fading (PlusMenu.tsx adds and clears the same class around its own
     close; adding it here too means the scrim never starts on the slow one). */
  if (m === 'plus') root.remove('mnPlusClosing');
  else if (root.contains('mnPlusOpen')) root.add('mnPlusClosing');
  root.toggle('mnPlusOpen', m === 'plus');
  root.toggle('mnBrainOpen', m === 'brain');
  emit();
}
export const menuOpen = (): MenuId => open;
export function useMenu(): MenuId {
  return useSyncExternalStore(subscribe, () => open, () => null);
}

/* ── Brain settings kept on this device ───────────────────────────────── */

export type Length = 'Short' | 'Normal' | 'Detailed';
export type PermIn = 'Ask' | 'Always' | 'Never';
export type PermOut = 'Ask' | 'Never';
export type PermHow = 'Card' | 'Text';

/** Settings that apply everywhere, on this device.
 *  TODO-backend: none of these reach the server yet (no field in the request,
 *  no prompt line). They are stored so the choice sticks and the card reads
 *  true; wiring them is a server change he has not approved. For Initiative,
 *  the prompt should scale the behavior by the percent (0 = fully Guide me,
 *  50 = Team up, 100 = fully Take the lead, with everything in between a
 *  blend), not just pick one of the three zones. */
export interface BrainPrefs {
  len: Length;
  /** Initiative, 0–100 (whole numbers). Guide me 0–33, Team up 34–66, Take
   *  the lead 67–100; 50 is the default. Replaced the old `ini` (0/1/2). */
  initiative: number;
  pIn: PermIn;
  pOut: PermOut;
  pHow: PermHow;
  /** Use memory in this chat. */
  mem: boolean;
}

/** Per-chat, in memory only (like the turn): gone on reload, as a chat's
 *  settings are today.
 *  TODO-backend: the instructions are not sent; Temporary does not yet stop
 *  the chat from being saved. */
export interface BrainChat {
  inst: string;
  temp: boolean;
}

const PREFS_KEY = 'eumae:brainPrefs';
const WEB_KEY = 'eumae:skill-websearch'; // Settings → Skills → Web search, same key and shape
const DEFAULT_PREFS: BrainPrefs = { len: 'Normal', initiative: 50, pIn: 'Ask', pOut: 'Ask', pHow: 'Card', mem: true };

function readPrefs(): BrainPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as (Partial<BrainPrefs> & { ini?: unknown }) | null;
    if (!v || typeof v !== 'object') return { ...DEFAULT_PREFS };
    /* Migration: the three-stop slider stored `ini` 0/1/2 → 0/50/100. */
    const { ini, ...rest } = v;
    const out: BrainPrefs = { ...DEFAULT_PREFS, ...rest };
    if (typeof rest.initiative !== 'number' && (ini === 0 || ini === 1 || ini === 2)) out.initiative = ini * 50;
    out.initiative = Number.isFinite(out.initiative) ? Math.min(100, Math.max(0, Math.round(out.initiative))) : 50;
    return out;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}
function readWeb(): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(WEB_KEY) ?? 'null') as unknown;
    return typeof v === 'boolean' ? v : true;
  } catch {
    return true;
  }
}

interface BrainState {
  prefs: BrainPrefs;
  chat: BrainChat;
  /** Web search, shared with Settings → Skills (TODO-backend: the server does
   *  not read it yet, same as before). */
  web: boolean;
}
let brain: BrainState = { prefs: readPrefs(), chat: { inst: '', temp: false }, web: readWeb() };
const bsubs = new Set<() => void>();
const bsub = (f: () => void) => {
  bsubs.add(f);
  return () => bsubs.delete(f);
};

export function useBrain(): BrainState {
  return useSyncExternalStore(bsub, () => brain, () => brain);
}
export function setPrefs(p: Partial<BrainPrefs>): void {
  brain = { ...brain, prefs: { ...brain.prefs, ...p } };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(brain.prefs));
  } catch {
    /* storage unavailable */
  }
  bsubs.forEach((f) => f());
}
export function setChat(c: Partial<BrainChat>): void {
  brain = { ...brain, chat: { ...brain.chat, ...c } };
  bsubs.forEach((f) => f());
}
export function setWeb(on: boolean): void {
  brain = { ...brain, web: on };
  try {
    localStorage.setItem(WEB_KEY, JSON.stringify(on));
  } catch {
    /* storage unavailable */
  }
  bsubs.forEach((f) => f());
}
/** A new chat starts with its own instructions and saved state. */
export function resetChat(): void {
  setChat({ inst: '', temp: false });
}

/** Write one of the app's existing `eumae:` settings the way Settings'
 *  `useStored` does (JSON), for voice, speed and language. */
export function writeStored(key: string, v: unknown): void {
  try {
    localStorage.setItem('eumae:' + key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

/** Which Initiative zone a percent is in: 0 Guide me (0–33), 1 Team up
 *  (34–66), 2 Take the lead (67–100). */
export const iniZone = (n: number): 0 | 1 | 2 => (n <= 33 ? 0 : n <= 66 ? 1 : 2);
