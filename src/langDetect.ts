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
