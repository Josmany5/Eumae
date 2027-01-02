/* Voice language — the one language the mic listens in, Eumae answers in, and
 * read-aloud speaks in, or Auto, which follows the person (Jan 1).
 *
 * The list is Google's Chirp 3: HD locales (cloud.google.com/text-to-speech/docs/
 * chirp3-hd, read 2026-10-20): 54 locales, 48 languages. Read-aloud is the
 * narrowest of the three, so it decides what is offered. `rec` is the tag the
 * browser's speech recogniser is given, which differs from the voice locale in
 * three places (Arabic, Mandarin, Cantonese).
 *
 * The setting is stored by Settings through `useStored` under `eumae:voiceLang`,
 * as JSON, and read here at the moment it is needed — no subscription, so a
 * change lands on the next thing said. */

export interface VoiceLang {
  /** Google's TTS locale, and the stored value. */
  code: string;
  /** What the picker shows, in the language itself. */
  label: string;
  /** The English name Eumae is told to answer in. */
  english: string;
  /** The tag the browser's recogniser listens with. */
  rec: string;
}

const L = (code: string, label: string, english: string, rec = code): VoiceLang => ({ code, label, english, rec });

export const VOICE_LANGS: VoiceLang[] = [
  L('en-US', 'English (US)', 'English'),
  L('en-GB', 'English (UK)', 'English'),
  L('en-AU', 'English (Australia)', 'English'),
  L('en-IN', 'English (India)', 'English'),
  L('es-US', 'Español (EE. UU.)', 'Spanish'),
  L('es-ES', 'Español (España)', 'Spanish'),
  L('pt-BR', 'Português (Brasil)', 'Portuguese'),
  L('fr-FR', 'Français (France)', 'French'),
  L('fr-CA', 'Français (Canada)', 'French'),
  L('it-IT', 'Italiano', 'Italian'),
  L('de-DE', 'Deutsch', 'German'),
  L('nl-NL', 'Nederlands', 'Dutch'),
  L('nl-BE', 'Nederlands (België)', 'Dutch'),
  L('cmn-CN', '中文（普通话）', 'Mandarin Chinese (Simplified)', 'zh-CN'),
  L('yue-HK', '粵語（香港）', 'Cantonese (Traditional Chinese)', 'zh-HK'),
  L('ja-JP', '日本語', 'Japanese'),
  L('ko-KR', '한국어', 'Korean'),
  L('ar-XA', 'العربية', 'Arabic', 'ar-SA'),
  L('hi-IN', 'हिन्दी', 'Hindi'),
  L('bn-IN', 'বাংলা', 'Bengali'),
  L('ur-IN', 'اردو', 'Urdu'),
  L('pa-IN', 'ਪੰਜਾਬੀ', 'Punjabi'),
  L('gu-IN', 'ગુજરાતી', 'Gujarati'),
  L('mr-IN', 'मराठी', 'Marathi'),
  L('ta-IN', 'தமிழ்', 'Tamil'),
  L('te-IN', 'తెలుగు', 'Telugu'),
  L('kn-IN', 'ಕನ್ನಡ', 'Kannada'),
  L('ml-IN', 'മലയാളം', 'Malayalam'),
  L('ru-RU', 'Русский', 'Russian'),
  L('uk-UA', 'Українська', 'Ukrainian'),
  L('pl-PL', 'Polski', 'Polish'),
  L('cs-CZ', 'Čeština', 'Czech'),
  L('sk-SK', 'Slovenčina', 'Slovak'),
  L('sl-SI', 'Slovenščina', 'Slovenian'),
  L('hr-HR', 'Hrvatski', 'Croatian'),
  L('sr-RS', 'Српски', 'Serbian (Cyrillic)'),
  L('bg-BG', 'Български', 'Bulgarian'),
  L('ro-RO', 'Română', 'Romanian'),
  L('hu-HU', 'Magyar', 'Hungarian'),
  L('el-GR', 'Ελληνικά', 'Greek'),
  L('tr-TR', 'Türkçe', 'Turkish'),
  L('he-IL', 'עברית', 'Hebrew'),
  L('sv-SE', 'Svenska', 'Swedish'),
  L('nb-NO', 'Norsk bokmål', 'Norwegian'),
  L('da-DK', 'Dansk', 'Danish'),
  L('fi-FI', 'Suomi', 'Finnish'),
  L('et-EE', 'Eesti', 'Estonian'),
  L('lv-LV', 'Latviešu', 'Latvian'),
  L('lt-LT', 'Lietuvių', 'Lithuanian'),
  L('id-ID', 'Bahasa Indonesia', 'Indonesian'),
  L('vi-VN', 'Tiếng Việt', 'Vietnamese'),
  L('th-TH', 'ไทย', 'Thai'),
  L('sw-KE', 'Kiswahili', 'Swahili'),
];

/** Auto (his call, Jan 1): Eumae answers in whatever language you are using
 *  and follows you when you switch or mix (language learning), and read-aloud
 *  picks each sentence's accent from its own words (src/langDetect.ts). The mic
 *  listens in the phone's own language. It is the default. */
export const AUTO_VOICE_LANG: VoiceLang = {
  code: 'auto',
  label: 'Auto',
  english: 'Auto',
  get rec() {
    return (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  },
};
export const isAutoLang = (l: VoiceLang): boolean => l.code === AUTO_VOICE_LANG.code;

VOICE_LANGS.unshift(AUTO_VOICE_LANG);

export const DEFAULT_VOICE_LANG = AUTO_VOICE_LANG;

const LANG_KEY = 'eumae:voiceLang';

/* Once per device (his call, Jan 1: Auto is the default): a language picked
   before Auto existed moves to Auto. Picking a language after this sticks. */
const AUTO_MOVE_KEY = 'eumae:voiceLangAutoMove';
try {
  if (typeof localStorage !== 'undefined' && !localStorage.getItem(AUTO_MOVE_KEY)) {
    localStorage.setItem(LANG_KEY, JSON.stringify(AUTO_VOICE_LANG.code));
    localStorage.setItem(AUTO_MOVE_KEY, '1');
  }
} catch {
  /* Storage blocked: the default is Auto anyway. */
}

export function voiceLangByCode(code: unknown): VoiceLang {
  return VOICE_LANGS.find((l) => l.code === code) ?? DEFAULT_VOICE_LANG;
}

/** The setting as it stands, or Auto. */
export function storedVoiceLang(): VoiceLang {
  try {
    return voiceLangByCode(JSON.parse(localStorage.getItem(LANG_KEY) ?? 'null'));
  } catch {
    return DEFAULT_VOICE_LANG;
  }
}

/** The same rule in one line, riding under the newest message, where the model
 *  weighs it most. It goes to the model only; the thread stores what was typed.
 *
 *  The long form of the rule — the paragraph that opens "LANGUAGE (app setting"
 *  — is composed on the server now (api/_prompts.ts, `composePrompt`), because
 *  it is an instruction and the browser may not write those. This side sends
 *  the language by name in `PromptSpec.lang`. */
export function replyLanguageNudge(l: VoiceLang = storedVoiceLang()): string {
  if (isAutoLang(l)) return '\n\n(Reply in the language I just used.)';
  return `\n\n(Reply in ${l.english}.)`;
}
