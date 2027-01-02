/* Which language a sentence is in, for read-aloud on Auto (Jan 1).
 *
 * Read-aloud asks for audio one sentence at a time (voice.ts), so each sentence
 * can get its own accent: the same voice, in the locale its words are in. This
 * is a small guess, not a model: other scripts are told apart by their letters,
 * and Latin-script languages by their commonest short words and special
 * letters. A sentence too short to tell keeps the language of the one before.
 * Every answer is one of the Chirp 3: HD locales the server speaks. */

const SCRIPTS: [RegExp, string][] = [
  [/[\u3040-\u30ff]/, 'ja-JP'],
  [/[\uac00-\ud7af]/, 'ko-KR'],
  [/[\u4e00-\u9fff]/, 'cmn-CN'],
  [/[\u0679\u0688\u0691\u06ba\u06be\u06c1\u06d2]/, 'ur-IN'],
  [/[\u0600-\u06ff]/, 'ar-XA'],
  [/[\u0590-\u05ff]/, 'he-IL'],
  [/[\u0900-\u097f]/, 'hi-IN'],
  [/[\u0980-\u09ff]/, 'bn-IN'],
  [/[\u0a00-\u0a7f]/, 'pa-IN'],
  [/[\u0a80-\u0aff]/, 'gu-IN'],
  [/[\u0b80-\u0bff]/, 'ta-IN'],
  [/[\u0c00-\u0c7f]/, 'te-IN'],
  [/[\u0c80-\u0cff]/, 'kn-IN'],
  [/[\u0d00-\u0d7f]/, 'ml-IN'],
  [/[\u0e00-\u0e7f]/, 'th-TH'],
  [/[\u0370-\u03ff]/, 'el-GR'],
  [/[іїєґ]/i, 'uk-UA'],
  [/[ђјљњћџ]/i, 'sr-RS'],
  [/[\u0400-\u04ff]/, 'ru-RU'],
];

/* Short, common words that mostly belong to one language, plus letters that
   only a few use. Each hit scores a point; letters score two. */
const LATIN: { loc: string; words: string[]; letters?: RegExp }[] = [
  { loc: 'en-US', words: ['the', 'and', 'you', 'is', 'are', 'to', 'of', 'it', 'that', 'with', 'this', 'what', 'have', 'for', 'was', 'my', 'your', 'i', 'do', 'can', 'how', 'not', 'be'] },
  { loc: 'es-US', words: ['el', 'la', 'los', 'las', 'y', 'es', 'que', 'de', 'en', 'un', 'una', 'por', 'para', 'con', 'no', 'yo', 'tú', 'qué', 'cómo', 'muy', 'pero', 'está', 'estoy', 'hola', 'sí', 'gracias', 'bien', 'eres', 'soy'], letters: /[ñ¿¡]/ },
  { loc: 'pt-BR', words: ['o', 'os', 'as', 'e', 'é', 'que', 'de', 'em', 'um', 'uma', 'não', 'você', 'eu', 'com', 'para', 'muito', 'obrigado', 'obrigada', 'olá', 'está', 'sou', 'isso'], letters: /[ãõ]/ },
  { loc: 'fr-FR', words: ['le', 'la', 'les', 'et', 'est', 'je', 'tu', 'vous', 'nous', 'une', 'des', 'du', 'pas', 'que', 'qui', 'avec', 'pour', 'dans', 'bonjour', 'merci', 'oui', 'suis', "c'est", 'très'], letters: /[èêëàâœ]/ },
  { loc: 'it-IT', words: ['il', 'lo', 'gli', 'le', 'e', 'è', 'che', 'di', 'un', 'una', 'non', 'sono', 'sei', 'io', 'tu', 'per', 'con', 'ciao', 'grazie', 'molto', 'come', 'anche', 'questo'], letters: /[ìò]/ },
  { loc: 'de-DE', words: ['der', 'die', 'das', 'und', 'ist', 'ich', 'du', 'nicht', 'ein', 'eine', 'mit', 'zu', 'auf', 'für', 'sie', 'wir', 'danke', 'hallo', 'ja', 'nein', 'bin', 'sehr'], letters: /[ßäöü]/ },
  { loc: 'nl-NL', words: ['de', 'het', 'een', 'en', 'is', 'ik', 'je', 'niet', 'van', 'dat', 'met', 'voor', 'zijn', 'wij', 'hoe', 'dank', 'goed', 'ook'], letters: /ij/ },
  { loc: 'pl-PL', words: ['i', 'w', 'nie', 'to', 'jest', 'się', 'na', 'że', 'jak', 'ja', 'ty', 'dziękuję', 'tak', 'cześć'], letters: /[łąęśżźćń]/ },
  { loc: 'tr-TR', words: ['ve', 'bir', 'bu', 'ne', 'ben', 'sen', 'değil', 'evet', 'hayır', 'merhaba', 'teşekkürler', 'için', 'çok'], letters: /[ğşı]/ },
  { loc: 'vi-VN', words: ['và', 'là', 'của', 'có', 'không', 'tôi', 'bạn', 'một', 'những', 'cảm', 'ơn', 'xin', 'chào'], letters: /[ơưđạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/ },
  { loc: 'id-ID', words: ['dan', 'yang', 'ini', 'itu', 'saya', 'anda', 'tidak', 'ada', 'dengan', 'untuk', 'terima', 'kasih', 'apa', 'bisa'] },
  { loc: 'sv-SE', words: ['och', 'är', 'jag', 'du', 'det', 'att', 'inte', 'en', 'ett', 'med', 'för', 'tack', 'hej', 'som'], letters: /[å]/ },
];

const MIN_WORDS = 3;

export function detectLocale(text: string, fallback = 'en-US'): string {
  const t = text.trim();
  if (!t) return fallback;
  for (const [re, loc] of SCRIPTS) if (re.test(t)) return loc;
  const lower = t.toLowerCase();
  const words = lower.match(/[\p{L}']+/gu) ?? [];
  if (words.length < MIN_WORDS && !LATIN.some((l) => l.letters?.test(lower))) return fallback;
  let best = fallback;
  let top = 0;
  for (const l of LATIN) {
    const set = new Set(l.words);
    let score = 0;
    for (const w of words) if (set.has(w)) score++;
    if (l.letters && l.letters.test(lower)) score += 2;
    if (score > top) {
      top = score;
      best = l.loc;
    }
  }
  return top > 0 ? best : fallback;
}

/* ── Marked phrases (Jan 1, his pick) ─────────────────────────────────────
   On Auto, Eumae wraps a word or phrase in another language than the words
   around it in its language's code: <it>buongiorno</it>. Chat shows the phrase
   highlighted (md.ts; tap it to hear it), and read-aloud says it in that
   language's accent, the same voice, while the words around keep theirs. */

/** Tag code to a Chirp 3: HD locale. Only these codes count as tags, so a
 *  stray <div> or <br> in a reply is never taken for one. */
export const TAG_LOCALE: Record<string, string> = {
  en: 'en-US', es: 'es-US', pt: 'pt-BR', fr: 'fr-FR', it: 'it-IT', de: 'de-DE', nl: 'nl-NL',
  zh: 'cmn-CN', cmn: 'cmn-CN', yue: 'yue-HK', ja: 'ja-JP', ko: 'ko-KR', ar: 'ar-XA', hi: 'hi-IN',
  bn: 'bn-IN', ur: 'ur-IN', pa: 'pa-IN', gu: 'gu-IN', mr: 'mr-IN', ta: 'ta-IN', te: 'te-IN',
  kn: 'kn-IN', ml: 'ml-IN', ru: 'ru-RU', uk: 'uk-UA', pl: 'pl-PL', cs: 'cs-CZ', sk: 'sk-SK',
  sl: 'sl-SI', hr: 'hr-HR', sr: 'sr-RS', bg: 'bg-BG', ro: 'ro-RO', hu: 'hu-HU', el: 'el-GR',
  tr: 'tr-TR', he: 'he-IL', sv: 'sv-SE', nb: 'nb-NO', no: 'nb-NO', da: 'da-DK', fi: 'fi-FI',
  et: 'et-EE', lv: 'lv-LV', lt: 'lt-LT', id: 'id-ID', vi: 'vi-VN', th: 'th-TH', sw: 'sw-KE',
};
export const TAG_CODES = Object.keys(TAG_LOCALE);
const TAG_ALT = TAG_CODES.join('|');

/** <it>…</it> pairs, case-insensitive, never across a line. */
export const TAG_PAIR = new RegExp(`<(${TAG_ALT})>([^<\n]*?)</\\1>`, 'gi');
/** Any single open or close tag. */
export const TAG_ANY = new RegExp(`</?(?:${TAG_ALT})>`, 'gi');

/** The text with its marks taken out (what is read, copied or titled). */
export function stripLangTags(text: string): string {
  return text.replace(TAG_ANY, '');
}

export interface LangSpan {
  text: string;
  /** The marked phrase's locale, or null for the words around it. */
  loc: string | null;
}

/** Split a piece of text at its marks. `open` is a mark left open by the piece
 *  before (a phrase ending in "?" is cut into two sentences), and the answer
 *  says which mark, if any, is still open at the end. */
export function splitLangSpans(text: string, open: string | null = null): { spans: LangSpan[]; open: string | null } {
  const spans: LangSpan[] = [];
  const re = new RegExp(`<(/?)(${TAG_ALT})>`, 'gi');
  let at = 0;
  let cur = open;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(at, m.index);
    if (before) spans.push({ text: before, loc: cur ? TAG_LOCALE[cur] : null });
    const code = m[2].toLowerCase();
    cur = m[1] ? (cur === code ? null : cur) : code;
    at = m.index + m[0].length;
  }
  const rest = text.slice(at);
  if (rest) spans.push({ text: rest, loc: cur ? TAG_LOCALE[cur] : null });
  return { spans, open: cur };
}
