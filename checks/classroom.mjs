#!/usr/bin/env node
/* Classroom check - courses + progress + quiz, real code. */
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

function loadMod(path) {
  const r = buildSync({
    entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
  });
  return r.outputFiles[0].text;
}

const js = loadMod('../src/classroom.ts');

const failures = [];
let ran = 0;
const check = (name, cond, detail) => {
  ran += 1;
  if (!cond) { failures.push(name); console.log('FAIL  ' + name + (detail ? ' - ' + detail : '')); }
  else { console.log('PASS  ' + name); }
};

function run(setup, body) {
  const store = {};
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  setup(store);
  const mod = { exports: {} };
  const load = new Function('module', 'exports', 'localStorage', js + '\nreturn module.exports;');
  const ns = load(mod, mod.exports, localStorage);
  const names = Object.keys(ns).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k));
  const fn = new Function('ns', 'localStorage', 'const {' + names.join(', ') + '} = ns; return (' + body + ');');
  return { out: fn(ns, localStorage), store };
}

// 1. Two courses, seed percents + lessons verbatim.
{
  const { out } = run(() => {}, '(() => ({ n: COURSE_ORDER.length, sp: COURSES.Spanish.p, ai: COURSES["AI Engineering"].p, les: COURSES.Spanish.les.length }))()');
  check('courses', out.n === 2 && out.sp === 42 && out.ai === 30 && out.les === 3, JSON.stringify(out));
}

// 2. Progress recomputes from lessons; marking one moves it.
{
  const { out } = run(() => {}, '(() => { const a = courseProgress("Spanish"); markLessonDone("Spanish", "Lesson 5 · The past tense"); const b = courseProgress("Spanish"); return { a, b }; })()');
  check('progress', out.a === 33 && out.b === 67, JSON.stringify(out));
}

// 3. Quiz right answer resolves; unknown course is null.
{
  const { out } = run(() => {}, '(() => ({ r: quizRight("Spanish"), n: quizRight("Nope") }))()');
  check('quiz', out.r === 'La cuenta, por favor' && out.n === null, JSON.stringify(out));
}

// 4. Sections + tutorials verbatim counts.
{
  const { out } = run(() => {}, '(() => ({ s: SECTION_ORDER.length, tuts: Object.keys(TUTORIALS).length, digest: DIGEST.length }))()');
  check('sections', out.s === 4 && out.tuts === 6 && out.digest === 3, JSON.stringify(out));
}

// 5. Bad stored progress falls back clean.
{
  const { out } = run((store) => { store['eumae:classroom'] = 'nope{'; }, '(() => courseProgress("Spanish"))()');
  check('bad-falls-back', out === 33, JSON.stringify(out));
}

// 6. A kept link lands in front of the seed three, deduped, kind read off it.
{
  const { out } = run(() => {}, '(() => { const a = digestItems().length; const m1 = addDigest("https://www.youtube.com/watch?v=abc"); const m2 = addDigest("https://www.youtube.com/watch?v=abc"); const list = digestItems(); return { a, m1, m2, n: list.length, first: list[0] }; })()');
  check('digest-keeps', out.a === 3 && out.n === 4 && out.first.t === 'youtube.com' && out.first.k === 'VID' && out.first.u === 'https://www.youtube.com/watch?v=abc', JSON.stringify(out));
  check('digest-dedupes', out.m2 === 'That is already in the Digest.', out.m2);
}

// 7. Deleting every row leaves the Digest empty - the seeds do not come back.
{
  const { out } = run(() => {}, '(() => { for (let i = 0; i < 3; i++) removeDigest(0); return { n: digestItems().length, gone: removeDigest(0) }; })()');
  check('digest-empty-stays-empty', out.n === 0 && out.gone === false, JSON.stringify(out));
}

// 8. Flashcards: seed cards, a known mark sticks, an index off the deck is refused.
{
  const { out } = run(() => {}, '(() => { const n = flashcards("Spanish").length; const b = isCardKnown("Spanish", 0); markCardKnown("Spanish", 0); markCardKnown("Spanish", 99); return { n, b, a: isCardKnown("Spanish", 0), bad: isCardKnown("Spanish", 99) }; })()');
  check('flashcards', out.n === 2 && out.b === false && out.a === true && out.bad === false, JSON.stringify(out));
}

// 9. A stored digest and card marks survive a reload.
{
  const { out } = run((store) => {
    store['eumae:classroom'] = JSON.stringify({ done: {}, digest: [{ t: 'kept', k: 'LINK', d: 'Link · saved just now' }], known: { Spanish: [1] } });
  }, '(() => ({ n: digestItems().length, t: digestItems()[0].t, k: isCardKnown("Spanish", 1), p: courseProgress("Spanish") }))()');
  check('normalize-keeps-new-fields', out.n === 1 && out.t === 'kept' && out.k === true && out.p === 33, JSON.stringify(out));
}

// 10. Marking a lesson done does not clobber the digest or the card marks.
{
  const { out } = run(() => {}, '(() => { addDigest("https://example.com/a"); markCardKnown("Spanish", 0); markLessonDone("Spanish", "Lesson 5 · The past tense"); return { d: digestItems().length, k: isCardKnown("Spanish", 0), p: courseProgress("Spanish") }; })()');
  check('no-store-clobber', out.d === 4 && out.k === true && out.p === 67, JSON.stringify(out));
}

if (failures.length) { console.error('classroom: ' + failures.length + ' failed: ' + failures.join(', ')); process.exit(1); }
console.log('all ' + ran + ' passed');
