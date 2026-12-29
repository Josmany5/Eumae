/* The voices the app offers — by Google's own names.
 *
 *  The owner's own voice pane (screenshot, 2026-10-12) shows six, female first
 *  then male: Achernar, Aoede, Leda, Achird, Algieba, Alnilam. That is what this
 *  table now holds, in that order — the rows below replaced Kore, Puck and
 *  Fenrir, which the pane never showed.
 *
 *  The names here are the ones that API answers to: members of the thirty Chirp
 *  3: HD voices Google documents for en-US
 *  (cloud.google.com/text-to-speech/docs/chirp3-hd, read 2026-10-08 — the page
 *  the server's own table was checked against). The first is the voice the
 *  server already spoke: Achernar was its fallback, so the default is unchanged
 *  and a stored name this app no longer offers lands on it.
 *
 *  What that page gives per voice is a name, a gender and a recording — no
 *  adjectives at all. So `sound` is this app's own guide, written here, to how
 *  each voice reads: the one line in this file that Google's page does not
 *  contain, and the reason the row is worth reading at all. Play sample is
 *  where any description can be checked against the thing itself.
 */

export interface Voice {
  /** What the request sends: the name Google's API answers to, spelled whole so
   *  a stored value reads the same as a request. */
  id: string;
  /** What the row is called — the same name, without the `en-US-Chirp3-HD-`. */
  name: string;
  /** Google's column for this voice, not a guess (§ api/ai.ts, same table). */
  gender: 'Female' | 'Male';
  /** How this voice is to listen to — this app's own guide, since Google
   *  publishes none, and the reason the row is worth reading at all. */
  sound: string;
}

/** The six, in the order the pane shows them. The default is first, and it is
 *  the same one the server falls back to, so a request that names no voice is
 *  answered by the row that is ticked. */
export const VOICES: Voice[] = [
  {
    id: 'en-US-Chirp3-HD-Achernar',
    name: 'Achernar',
    gender: 'Female',
    sound: 'Warm and even, unhurried — the calm one for a long answer.',
  },
  {
    id: 'en-US-Chirp3-HD-Aoede',
    name: 'Aoede',
    gender: 'Female',
    sound: 'Clear and lyrical, light without hurrying — stories read easily.',
  },
  {
    id: 'en-US-Chirp3-HD-Leda',
    name: 'Leda',
    gender: 'Female',
    sound: 'Soft and close, slower than the rest — the bedtime one.',
  },
  {
    id: 'en-US-Chirp3-HD-Achird',
    name: 'Achird',
    gender: 'Male',
    sound: 'Low and steady, with a narrator\u2019s edge.',
  },
  {
    id: 'en-US-Chirp3-HD-Algieba',
    name: 'Algieba',
    gender: 'Male',
    sound: 'Full and measured, with weight behind it — the one for reading aloud.',
  },
  {
    id: 'en-US-Chirp3-HD-Alnilam',
    name: 'Alnilam',
    gender: 'Male',
    sound: 'Even and unhurried, middle of the road — nothing to trip over.',
  },
];

/** The one a request names when the setting is missing or unreadable. */
export const DEFAULT_VOICE: Voice = VOICES[0];

/* The setting lives under `eumae:voice`, written by Settings through `useStored`
   (Settings.tsx:53) — which stores JSON, so the value on disk is a quoted string
   and an old install holds `"Nova"`. Reading it here, in the module the voice is
   chosen from, instead of in the sender, is what keeps the wire honest: see
   `voiceName`. */
const VOICE_KEY = 'eumae:voice';

/** The row with this id — or with this bare name, since a value written by hand
 *  is as likely to say `Aoede` as `en-US-Chirp3-HD-Aoede`. Anything else at all is
 *  the default: a name this app no longer offers is a reason to speak in the
 *  default voice, never a reason to fail a reply. */
export function voiceById(id: unknown): Voice {
  return VOICES.find((v) => v.id === id || v.name === id) ?? DEFAULT_VOICE;
}

/** The setting as it stands, read where it is set rather than passed in: the two
 *  callers (`Settings`' sample button, `voice.ts`'s speak) are both one shot and
 *  neither has the value to hand. There is no subscription on purpose — a change
 *  lands on the next thing said, not on a re-render. */
export function storedVoice(): Voice {
  try {
    return voiceById(JSON.parse(localStorage.getItem(VOICE_KEY) ?? 'null'));
  } catch {
    /* No storage, or a value that is not JSON. Either way: the default. */
    return DEFAULT_VOICE;
  }
}

/** What travels as the voice name for a row. One function, so no call site can
 *  send a bare `name` (which Google would not know) or a label like `female`. */
export function voiceName(voice: Voice): string {
  return voice.id;
}

/* ── How fast it is read ──────────────────────────────────────────────────────
 *
 *  The server has taken a `rate` since `speak` was written (api/ai.ts:437): it
 *  parses the string, clamps it to 0.25–4.0 and hands it to Google as
 *  `speakingRate`. Nothing ever sent one, so every reply was read at 1.0 and the
 *  parameter was a promise with no caller — which is what the owner found when he
 *  went looking for the speed control (2026-10-08).
 *
 *  The four steps below are the ones Settings → Voice offers as buttons. The
 *  brain card's Voice page has a continuous slider instead (Dec 28: he wanted to
 *  drag to any spot), so the stored rate is any number from SPEED_MIN to
 *  SPEED_MAX, kept to SPEED_STEP. The old steps (0.75/1/1.25/1.5) are already
 *  numbers inside that range, so an old install needs no migration. Anything
 *  that is not a finite number is the default (1×); a number outside the range
 *  is clamped to it — the server clamps to 0.25–4.0 anyway.
 */

/** The slider's range. Google's `speakingRate` takes 0.25–4.0 and the server
 *  clamps to that; 0.5–2.0 is the part of it that still sounds like speech. */
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 2;
export const SPEED_STEP = 0.05;

/** A rate kept inside the range and on a 0.05 step (no float dust like 1.1500001). */
export function cleanSpeed(r: number): number {
  const c = Math.min(SPEED_MAX, Math.max(SPEED_MIN, r));
  return +(Math.round(c / SPEED_STEP) * SPEED_STEP).toFixed(2);
}

export interface Speed {
  /** What the speak request sends as `rate`, and what `speakRate` compares to. */
  rate: number;
  /** What the row shows. The same number, spelled the way a person writes it. */
  label: string;
}

export const SPEEDS: Speed[] = [
  { rate: 0.75, label: '0.75×' },
  { rate: 1, label: '1×' },
  { rate: 1.25, label: '1.25×' },
  { rate: 1.5, label: '1.5×' },
];

/** The step a missing or unreadable setting lands on: the middle one, and the
 *  speed every reply was read at before this setting existed. */
export const DEFAULT_SPEED = SPEEDS[1];

/** The setting lives under `eumae:voiceSpeed`, written by Settings through
 *  `useStored` (Settings.tsx:55) — which stores JSON, so the value on disk is a
 *  bare number and an old install holds nothing at all. Read here, in the module
 *  the voice settings live in, for the same reason `storedVoice` is: `voice.ts`
 *  asks for it at the start of a run and has no value to hand in. */
const SPEED_KEY = 'eumae:voiceSpeed';

/** The speed to read at, or the default. Any number is kept (clamped to the
 *  range, on the 0.05 step); anything else is the default. */
export function storedSpeed(): number {
  try {
    const stored = JSON.parse(localStorage.getItem(SPEED_KEY) ?? 'null') as unknown;
    return typeof stored === 'number' && Number.isFinite(stored) ? cleanSpeed(stored) : DEFAULT_SPEED.rate;
  } catch {
    /* No storage, or a value that is not JSON. Either way: the middle step. */
    return DEFAULT_SPEED.rate;
  }
}
