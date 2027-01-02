#!/usr/bin/env node
/* Server check — the server migration one step at a time.
 *
 * It starts at S0 with the two source rules the device wipe rests on: every
 * browser key the app names is under the `eumae:` prefix, and the only
 * IndexedDB database it opens is `eumae-uploads`. Sign-out clears the prefix
 * and deletes that one database (src/wipe.ts); a new key outside the prefix
 * or a second database would survive sign-out silently, so both are gates.
 *
 * S1 adds the sign-out flow, run for real against the project's own modules
 * bundled with esbuild — localStorage, IndexedDB and Supabase stubbed. That
 * half also holds two leaving rules: sign-out ends this device's session only
 * (`scope: 'local'`), and a tab that sees the session end stops writing and
 * reloads to the sign-in screen.
 *
 * S2 holds the price on the server: every built file in dist/assets is read
 * and searched for a dollar rate, a per-million unit or the model price table
 * (api/_usage.ts). A tool-text half was planned for S7 and dropped once S7
 * moved the catalog under api/_tools/: no tool description ships to the
 * browser, so there is nothing left to scan for.
 *
 * S4-S7 (the rest of the file): memory and state come from the caller's own
 * rows, the round loop is the server's (api/_tools/turn.ts), and plans are
 * staged in `public.plans` and approved, cancelled or undone by api/act.ts.
 * The last three checks hold the approval itself: a plan edited in the
 * database is re-verified and refused, a failing step writes nothing, and the
 * service key lives only in the meter and the log (api/_usage.ts,
 * api/_turnlog.ts).
 *
 * Exit codes: 0 everything holds, 1 something does not.
 */
import { build } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { aiStubs, fakeRes, framesOf } from './_harness.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

const failures = [];
let ran = 0;
const check = (name, cond, detail) => {
  ran += 1;
  if (!cond) {
    failures.push(name);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    console.log(`PASS  ${name}`);
  }
};

/* Comments stripped, so prose about a key cannot count as the key itself. */
const bare = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

function srcFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) out.push(...srcFiles(p));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const FILES = srcFiles(root + 'src').map((p) => ({ path: p.slice(root.length), code: bare(readFileSync(p, 'utf8')) }));

/* ── The source verdicts ─────────────────────────────────────────────────── */

{
  /* Key-shaped literals (`namespace:name`) are looked for on the lines that
     talk to storage or name a key constant — where a browser key can be
     written, and nowhere a MIME type or a colon in prose would be. */
  const KEYISH = /^[a-zA-Z][a-zA-Z0-9-]*:[a-zA-Z0-9:_.-]+$/;
  const leaks = [];
  let found = 0;
  for (const f of FILES) {
    for (const line of f.code.split('\n')) {
      if (!/localStorage|sessionStorage|createStore<|KEY|Key\b/.test(line)) continue;
      for (const m of line.matchAll(/'([^']+)'|"([^"]+)"/g)) {
        const lit = m[1] ?? m[2];
        if (!KEYISH.test(lit)) continue;
        found += 1;
        if (!lit.startsWith('eumae:')) leaks.push(`${f.path}: ${lit}`);
      }
    }
  }
  check('every-storage-key-is-eumae', leaks.length === 0, leaks.join('; '));
  check('key-scan-finds-the-keys', found >= 15, `only ${found} key-shaped literals found`);
}

{
  /* One IndexedDB database, named `eumae-uploads` — the one src/wipe.ts
     deletes. A second one would outlive sign-out. */
  const opens = [];
  for (const f of FILES) {
    for (const m of f.code.matchAll(/indexedDB\.open\(\s*([^,)]+)/g)) {
      let name = m[1].trim();
      if (/^['"]/.test(name)) name = name.slice(1, -1);
      else {
        const decl = new RegExp(`(?:const|let)\\s+${name}\\s*=\\s*['"]([^'"]+)['"]`).exec(f.code);
        name = decl ? decl[1] : `<unresolved ${m[1].trim()}>`;
      }
      opens.push({ path: f.path, name });
    }
  }
  const names = [...new Set(opens.map((o) => o.name))];
  check(
    'one-upload-database-named-eumae-uploads',
    names.length === 1 && names[0] === 'eumae-uploads',
    JSON.stringify(opens),
  );
}

/* ── The leaving flow, run ───────────────────────────────────────────────── */

/* The flow is bundled from the project's own modules — signout.ts pulls in
 * sync.ts, wipe.ts, uploads.ts, storage.ts, auth.ts and every store — with
 * the outside world stubbed: `@supabase/supabase-js` (a session can be
 * dictated and a network failure switched on), `react` (so useAuth's store
 * can be read), localStorage/sessionStorage (plain maps) and IndexedDB (a
 * delete that succeeds or fails, recorded). No network is touched. */

const S = {};
globalThis.__srv = S;

const REACT_STUB = `export function useSyncExternalStore(sub, get) { return get(); }
export function useEffect() {}`;

const SUPABASE_STUB = `export function createClient() {
  const s = globalThis.__srv;
  function table(name) {
    const q = {
      select() { return q; },
      eq() { return q; },
      is() { return q; },
      range() { return q; },
      insert() { return q; },
      update() { return q; },
      upsert() {
        s.upserts += 1;
        return Promise.resolve({ error: s.fail ? { message: 'offline' } : null });
      },
      single() {
        s.memSeq += 1;
        return Promise.resolve({ data: { id: 'mem-' + s.memSeq }, error: null });
      },
      then(onOk, onErr) {
        const res = s.fail ? { data: null, error: { message: 'offline' } } : { data: [], error: null };
        return Promise.resolve(res).then(onOk, onErr);
      },
    };
    return q;
  }
  return {
    from(name) { return table(name); },
    auth: {
      onAuthStateChange(cb) { s.authCbs.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      async getSession() { return { data: { session: s.session } }; },
      async signOut(opts) { s.signOuts += 1; s.signOutScopes.push(opts?.scope ?? 'global'); return { error: null }; },
    },
  };
}`;

const stubs = {
  name: 'stubs',
  setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'stub' }));
    b.onResolve({ filter: /^@supabase\/supabase-js$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({
      contents: a.path === 'react' ? REACT_STUB : SUPABASE_STUB,
      loader: 'js',
    }));
  },
};

const ENTRY = [
  "export * from './src/signout';",
  "export * from './src/sync';",
  "export * from './src/wipe';",
  "export * from './src/storage';",
  "export * from './src/tasks';",
  "export * from './src/uploads';",
  "export * from './src/auth';",
].join('\n');

const BUNDLE = (
  await build({
    stdin: { contents: ENTRY, resolveDir: root, loader: 'ts' },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
    plugins: [stubs],
    define: {
      'import.meta.env': JSON.stringify({
        VITE_SUPABASE_URL: 'https://stub.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'stub-key',
      }),
    },
  })
).outputFiles[0].text;

/* A fresh copy of the module graph per scenario: state is module scope, and
   the point of these tests is to start clean. */
function load() {
  const mod = { exports: {} };
  new Function('module', 'exports', `${BUNDLE}\nreturn module.exports;`)(mod, mod.exports);
  return mod.exports;
}

/* An in-memory Storage with the full surface. */
function makeStorage(seed) {
  const m = new Map(Object.entries(seed ?? {}));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      m.set(k, String(v));
    },
    removeItem: (k) => {
      m.delete(k);
    },
    dump: () => Object.fromEntries(m),
  };
}

function makeIdb(mode) {
  const log = { deletes: [] };
  globalThis.indexedDB = {
    deleteDatabase(name) {
      log.deletes.push(name);
      const req = {};
      setTimeout(() => {
        if (mode === 'fail') {
          req.error = new Error('denied');
          if (req.onerror) req.onerror();
        } else if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    },
  };
  return log;
}

const UPLOADS = [
  { id: 'u1', name: 'one.png', mimeType: 'image/png', size: 10, createdAt: 1, action: 'upload', kind: 'image' },
  { id: 'u2', name: 'two.jpg', mimeType: 'image/jpeg', size: 20, createdAt: 2, action: 'upload', kind: 'image' },
  { id: 'u3', name: 'three.pdf', mimeType: 'application/pdf', size: 30, createdAt: 3, action: 'upload', kind: 'pdf' },
];
const REAL_TASK = { id: 'seeded', t: 'Seeded task', d: 0, createdAt: 1 };

function freshSrv({ fail = false, seed = {}, idb = 'ok' } = {}) {
  Object.assign(S, {
    session: { access_token: 'tok-real', user: { id: 'u-real', email: 'real@example.com', is_anonymous: false } },
    signOuts: 0,
    signOutScopes: [],
    upserts: 0,
    memSeq: 0,
    fail,
    authCbs: [],
    reloads: 0,
  });
  globalThis.location = { reload: () => { S.reloads += 1; } };
  globalThis.localStorage = makeStorage(seed);
  globalThis.sessionStorage = makeStorage();
  return makeIdb(idb);
}

const eumaeKeys = (store) => Object.keys(store.dump()).filter((k) => k.startsWith('eumae:'));
const isSignedOut = (m) => m.useAuth().status === 'signed-out';

// 1. The words the box shows: exact counts, singulars, no zero.
{
  freshSrv();
  const m = load();
  check(
    'loss-line-words',
    m.lossLine(2, 3) === '2 changes and 3 photos' &&
      m.lossLine(1, 1) === '1 change and 1 photo' &&
      m.lossLine(2, 0) === '2 changes' &&
      m.lossLine(0, 1) === '1 photo',
    [m.lossLine(2, 3), m.lossLine(1, 1), m.lossLine(2, 0), m.lossLine(0, 1)].join(' | '),
  );
  const bUnsaved = m.lossBody('unsaved', 2, 3);
  check('unsaved-body-exact', bUnsaved.startsWith('2 changes and 3 photos will be lost.'), bUnsaved);
  const bChanges = m.lossBody('unsaved', 1, 0);
  check('unsaved-body-changes-only', bChanges.startsWith('1 change will be lost.') && !/photo/.test(bChanges), bChanges);
  const bPhotos = m.lossBody('photos', 0, 1);
  check('photos-body-exact', bPhotos.startsWith('1 photo will be lost.') && !/\b0\b/.test(bPhotos), bPhotos);
}

// 2. A save that cannot finish: counted exactly, nothing moves, then "anyway" wipes.
{
  const idb = freshSrv({ fail: true, seed: { 'eumae:uploads': JSON.stringify(UPLOADS), 'sb-x-auth-token': 'keep-me' } });
  const m = load();
  await m.startSync();
  m.createTask('one');
  m.createTask('two');
  const counts = m.unsyncedCounts();
  check('unsaved-counts-exact', counts.changes === 2 && counts.photos === 3, JSON.stringify(counts));
  const r = await m.signOutUser();
  check('failed-save-asks-first', !r.done && r.reason === 'unsaved' && r.changes === 2 && r.photos === 3, JSON.stringify(r));
  check(
    'failed-save-nothing-wiped',
    !!globalThis.localStorage.getItem('eumae:tasks') &&
      !!globalThis.localStorage.getItem('eumae:uploads') &&
      S.signOuts === 0 &&
      idb.deletes.length === 0 &&
      m.useAuth().status === 'signed-in',
    `signOuts=${S.signOuts} deletes=${idb.deletes.length}`,
  );
  const upsBefore = S.upserts;
  const w = await m.signOutUser({ anyway: true });
  const left = Object.keys(globalThis.localStorage.dump());
  check(
    'anyway-wipes-and-signs-out',
    w.done &&
      eumaeKeys(globalThis.localStorage).length === 0 &&
      eumaeKeys(globalThis.sessionStorage).length === 0 &&
      idb.deletes.includes('eumae-uploads') &&
      S.signOuts === 1 &&
      isSignedOut(m),
    JSON.stringify({ w, left, signOuts: S.signOuts }),
  );
  check('anyway-keeps-foreign-keys', globalThis.localStorage.getItem('sb-x-auth-token') === 'keep-me', JSON.stringify(left));
  check('anyway-does-not-retry-the-save', S.upserts === upsBefore, `${upsBefore} → ${S.upserts}`);
  check(
    'after-wipe-nothing-counts',
    JSON.stringify(m.unsyncedCounts()) === '{"changes":0,"photos":0}',
    JSON.stringify(m.unsyncedCounts()),
  );
  m.stopSync();
}

// 3. A save that finishes: no change warning; photos still warn; the wipe resets the stores.
{
  const seed = {
    'eumae:tasks': JSON.stringify([REAL_TASK]),
    'eumae:uploads': JSON.stringify(UPLOADS),
    'eumae:theme': JSON.stringify('dark'),
    'sb-x-auth-token': 'keep-me',
  };
  const idb = freshSrv({ fail: false, seed });
  globalThis.sessionStorage = makeStorage({ 'eumae:session': '1', foreign: 'y' });
  const m = load();
  await m.startSync();
  const counts = m.unsyncedCounts();
  check('saved-counts-photos-only', counts.changes === 0 && counts.photos === 3, JSON.stringify(counts));
  const r = await m.signOutUser();
  check('photos-ask-first', !r.done && r.reason === 'photos' && r.changes === 0 && r.photos === 3, JSON.stringify(r));
  check(
    'photos-ask-nothing-wiped',
    !!globalThis.localStorage.getItem('eumae:uploads') && S.signOuts === 0 && idb.deletes.length === 0,
    '',
  );
  const w = await m.signOutUser({ anyway: true });
  check(
    'photos-anyway-wipes-everything',
    w.done &&
      eumaeKeys(globalThis.localStorage).length === 0 &&
      eumaeKeys(globalThis.sessionStorage).length === 0 &&
      !globalThis.sessionStorage.getItem('eumae:session') &&
      globalThis.sessionStorage.getItem('foreign') === 'y' &&
      idb.deletes.includes('eumae-uploads') &&
      S.signOuts === 1 &&
      isSignedOut(m),
    JSON.stringify({ w, left: Object.keys(globalThis.localStorage.dump()), signOuts: S.signOuts }),
  );
  check(
    'wipe-resets-store-caches',
    m.getTasks().every((t) => t.example === true) && m.listUploads().length === 0,
    JSON.stringify(m.getTasks()),
  );
  m.stopSync();
}

// 4. A wipe that fails: the person stays signed in, the device is untouched, sync lives.
{
  const idb = freshSrv({ fail: false, idb: 'fail', seed: { 'eumae:tasks': JSON.stringify([REAL_TASK]) } });
  const m = load();
  await m.startSync();
  const r = await m.signOutUser();
  check(
    'clear-failed-stays-signed-in',
    !r.done && r.reason === 'clear-failed' && S.signOuts === 0 && m.useAuth().status === 'signed-in',
    JSON.stringify(r),
  );
  check(
    'clear-failed-device-untouched',
    !!globalThis.localStorage.getItem('eumae:tasks') && idb.deletes.includes('eumae-uploads'),
    '',
  );
  m.createTask('after the failure');
  const f = await m.flushNow();
  check('clear-failed-sync-still-works', f.ok === true, JSON.stringify(f));
  m.stopSync();
}

// 5. Delete everything: no save, no warning, no network — wipe and sign out.
{
  const idb = freshSrv({ fail: true, seed: { 'eumae:uploads': JSON.stringify(UPLOADS) } });
  const m = load();
  await m.startSync();
  m.createTask('one');
  const upsBefore = S.upserts;
  const ok = await m.eraseDevice();
  check(
    'erase-wipes-without-saving',
    ok === true &&
      S.upserts === upsBefore &&
      eumaeKeys(globalThis.localStorage).length === 0 &&
      idb.deletes.includes('eumae-uploads') &&
      S.signOuts === 1 &&
      isSignedOut(m),
    JSON.stringify({ ok, ups: `${upsBefore} → ${S.upserts}`, signOuts: S.signOuts }),
  );
  m.stopSync();
}

// 6. A synced device, an offline edit: counts follow the base exactly.
{
  freshSrv({ fail: false });
  const m = load();
  await m.startSync();
  S.fail = true;
  const t = m.createTask('offline');
  const c1 = m.unsyncedCounts();
  check('offline-new-task-counts-one', c1.changes === 1 && c1.photos === 0, JSON.stringify(c1));
  m.deleteTask(t.id);
  const c0 = m.unsyncedCounts();
  check('created-then-deleted-counts-zero', c0.changes === 0, JSON.stringify(c0));
  m.createTask('offline two');
  const f = await m.flushNow();
  check('flush-now-reports-failure', f.ok === false && m.unsyncedCounts().changes === 1, JSON.stringify(f));
  S.fail = false;
  const f2 = await m.flushNow();
  check('flush-now-saves-when-back', f2.ok === true && m.unsyncedCounts().changes === 0, JSON.stringify(f2));
  const r = await m.signOutUser();
  check('clean-signout-no-box', r.done === true && S.signOuts === 1 && isSignedOut(m), JSON.stringify(r));
  check('sign-out-is-this-device-only', JSON.stringify(S.signOutScopes) === '["local"]', JSON.stringify(S.signOutScopes));
  m.stopSync();
}

// 7. wipeKeys alone: both storages, foreign keys kept, caches dropped.
{
  freshSrv({
    seed: {
      'eumae:tasks': JSON.stringify([REAL_TASK]),
      'eumae:uploads': JSON.stringify(UPLOADS),
      'other-app': 'x',
      'sb-proj-auth-token': 'tok',
    },
  });
  globalThis.sessionStorage = makeStorage({ 'eumae:session': '1', foreign: 'y' });
  const m = load();
  check('reads-before-wipe', m.getTasks().length === 1 && m.listUploads().length === 3, '');
  m.wipeKeys();
  check(
    'wipe-keys-local',
    !globalThis.localStorage.getItem('eumae:tasks') &&
      !globalThis.localStorage.getItem('eumae:uploads') &&
      globalThis.localStorage.getItem('other-app') === 'x' &&
      globalThis.localStorage.getItem('sb-proj-auth-token') === 'tok',
    JSON.stringify(globalThis.localStorage.dump()),
  );
  check(
    'wipe-keys-session',
    !globalThis.sessionStorage.getItem('eumae:session') && globalThis.sessionStorage.getItem('foreign') === 'y',
    JSON.stringify(globalThis.sessionStorage.dump()),
  );
  check(
    'wipe-keys-resets-caches',
    m.getTasks().every((t) => t.example === true) && m.listUploads().length === 0,
    JSON.stringify(m.getTasks()),
  );
}

// 8. The session ends somewhere else: an open tab stops writing and reloads.
{
  freshSrv({ fail: false });
  const m = load();
  await m.startSync();
  m.createTask('typed when the session ended');
  S.session = null;
  for (const cb of S.authCbs) cb('SIGNED_OUT', null);
  check('session-end-reloads-once', S.reloads === 1, String(S.reloads));
  check('session-end-status-off', m.syncStatus().status === 'off', m.syncStatus().status);
  const ups = S.upserts;
  await new Promise((resolve) => setTimeout(resolve, 900));
  check('session-end-writes-nothing-back', S.upserts === ups, `${ups} → ${S.upserts}`);
  check(
    'session-end-keeps-the-device',
    m.getTasks().some((t) => t.t === 'typed when the session ended'),
    JSON.stringify(m.getTasks().map((t) => t.t)),
  );
}

/* ── S2: the price stays on the server ───────────────────────────────────── *
 * The audit of src/ and api/ found the price book in one place, api/_usage.ts,
 * and the browser told only a percentage, a refill date and its own warning
 * threshold (api/usage.ts, src/usage.ts). This is the half that can be held
 * from outside: anything that reached the browser arrived in dist/assets, so
 * every built file is read and searched for the price book's own words. The
 * tool-text half was planned for S7 and dropped: by then the catalog lived
 * under api/_tools/ and the built bundle carried no tool text to scan for. */

{
  const distDir = root + 'dist/assets';
  let names = [];
  try {
    names = readdirSync(distDir);
  } catch {
    /* left empty: reported below as a failure, not a pass */
  }
  const built = names.map((name) => ({ name, text: readFileSync(distDir + '/' + name, 'utf8') }));
  check('dist-is-built', built.length > 0, 'dist/assets is missing — run npm run build first');

  const LEAKS = [
    /* A dollar amount with cents — the rate scale ($0.10, $0.014). The design
       template copy in the bundle has whole dollars only ($400, $185, …). */
    ['dollar-cents', /\$\s?\d*\.\d+/g],
    ['dollar-per-unit', /\$\s?\d[\d.,]*\s*(?:\/|per)\s*(?:1\s?M|million|thousand|1,?000|token|char)/gi],
    ['per-million', /per\s*(?:1\s?M|million|thousand\b|1,?000)\b/gi],
    ['price-book-words', /perMillionChars|perThousand|FREE_ALLOWANCE|ai_usage|cost_usd|imageOutput/g],
    ['price-book-models', /gemini-[\d.]+-(?:flash|pro)[\w.-]*|chirp3-hd/g],
    ['price-book-errors', /No (?:price|speech price|search price) for /g],
  ];
  const leaks = [];
  for (const [name, re] of LEAKS) {
    for (const f of built) {
      for (const m of f.text.matchAll(re)) {
        leaks.push(`${name} in ${f.name}: ${JSON.stringify(f.text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30))}`);
      }
    }
  }
  check('bundle-has-no-price', leaks.length === 0, leaks.join(' | '));

  /* The patterns are only a gate if they catch a price, so one sample holding
     every kind is run through each of them. */
  const SAMPLE =
    'gemini-3.8-flash costs $0.75 per 1M tokens and $14 per 1,000 searches; ' +
    'perMillionChars perThousand FREE_ALLOWANCE ai_usage cost_usd imageOutput chirp3-hd; ' +
    'No price for model gemini-9-nope';
  check(
    'price-patterns-catch-a-leak',
    LEAKS.every(([, re]) => new RegExp(re.source, re.flags).test(SAMPLE)),
    LEAKS.filter(([, re]) => !new RegExp(re.source, re.flags).test(SAMPLE))
      .map(([name]) => name)
      .join(', '),
  );

  /* The word "allowance" is allowed, once it is the sentence a person reads
     in Settings ("Each month comes with a free AI allowance…"); anywhere else
     — a constant, a figure, a second use — is a leak. */
  const allowances = built.flatMap((f) =>
    [...f.text.matchAll(/allowance/gi)].map((m) => ({
      file: f.name,
      around: f.text.slice(Math.max(0, m.index - 24), m.index + 24),
    })),
  );
  check(
    'bundle-allowance-only-in-the-copy',
    allowances.every((a) => a.around.includes('free AI allowance')),
    JSON.stringify(allowances),
  );
}

/* ── S3: what the server imports from the app is pure ─────────────────────── *\
 * S3a moved the tool list, the screening and the "make me a thing" marker to
 * the server's side: api/_prompts.ts imports src/eumae/catalog.ts (which
 * imports only ./schema), thing.ts and screen.ts. The endpoint is deployed on
 * its own, so every src/ module the api/ bundle reaches has to stay free of
 * the browser and React — and a store module only when it keeps its data
 * through createStore, which on the server is a per-request scope (S3b), never
 * the device (S5: the state readers). The bundle's own input list is the proof:
 * esbuild resolves `.js` -> `.ts` as Vercel's builder does, and anything a
 * transitive import pulled in shows up there.
 *
 * S3b holds the other half of that deploy: the live function is Node ESM
 * (`"type": "module"`), which does not guess a file extension the way esbuild
 * and Vite do. So every relative import in a file the server bundle reaches —
 * api/ and src/ alike — must spell its `.js` out. `api/` already did; the pure
 * `src/` modules arrived from the browser, where `./schema` was enough. The
 * check reads each reached file's source; the metafile says which those are. */
{
  const PURE = [
    /* S7: the tool catalog, schema, when, guess, screen, registry and
       dispatcher live under api/_tools/ now (they are the server's). What is
       left under src/ that the server still reaches is only pure store code:
       no React, no DOM at import, and every store through createStore (a
       per-request scope on the server, never the device). */
    'src/eumae/thing.ts',
    'src/eumae/plan.ts',
    /* S3b: api/_scope.ts imports src/storage.ts for the per-request scope. It
       imports nothing itself and touches localStorage only inside functions,
       behind a try — the server bundle only ever runs it in a request scope,
       which never reaches the device. */
    'src/storage.ts',
    /* S5: api/_state.ts builds Eumae's CURRENT STATE from the caller's rows by
       laying them into the request scope and asking the app's own readers for
       the counts. */
    'src/tasks.ts',
    'src/events.ts',
    'src/goals.ts',
    'src/projects.ts',
    'src/notes.ts',
    'src/due.ts',
    /* Dec 21: due.ts asks src/clock.ts for now; it imports nothing and holds
       only a resolver the server plugs the person's clock into. */
    'src/clock.ts',
    /* S6: the tool loop runs the real registry on the caller's rows (rows.ts
       fills the scope with them), which reads the library and the chats too. */
    'src/library.ts',
    'src/threads.ts',
    'src/milestones.ts',
  ];
  const leaked = [];
  const seen = new Set();
  const reached = new Set();
  for (const entry of ['api/ai.ts', 'api/_prompts.ts', 'api/act.ts']) {
    const built = await build({
      entryPoints: [root + entry],
      absWorkingDir: root,
      bundle: true,
      platform: 'node',
      format: 'esm',
      write: false,
      metafile: true,
      packages: 'external',
      logLevel: 'silent',
    });
    for (const input of Object.keys(built.metafile.inputs)) {
      reached.add(input);
      if (!input.startsWith('src/')) continue;
      seen.add(input);
      if (!PURE.includes(input)) leaked.push(`${entry} -> ${input}`);
    }
  }
  check('server-bundle-imports-only-pure-src', leaked.length === 0, leaked.join('; '));
  check(
    'server-bundle-reaches-the-tools',
    reached.has('api/_tools/screen.ts') &&
      reached.has('api/_tools/catalog.ts') &&
      reached.has('api/_tools/registry.ts') &&
      reached.has('api/_tools/turn.ts') &&
      reached.has('src/eumae/thing.ts'),
    [...reached].sort().join(', '),
  );

  /* Relative specifiers only (`./x`, `../x`): a package name is left alone,
     since "node:fs" and "esbuild" are not files in this repo. The forms are
     the ones a static import can take — `from '…'` covers `import … from`
     and `export … from`, plus the bare `import '…'` and `import('…')`. */
  const specifiers = (code) => {
    const out = [];
    for (const m of code.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (spec.startsWith('./') || spec.startsWith('../')) out.push(spec);
    }
    return out;
  };
  const badSpecs = [];
  let scanned = 0;
  let specCount = 0;
  for (const input of [...reached].sort()) {
    const code = bare(readFileSync(root + input, 'utf8'));
    scanned += 1;
    for (const spec of specifiers(code)) {
      specCount += 1;
      if (!spec.endsWith('.js')) badSpecs.push(`${input} -> ${spec}`);
    }
  }
  check('server-bundle-relative-imports-carry-js', badSpecs.length === 0, badSpecs.join('; '));
  check(
    'server-bundle-import-scan-sees-imports',
    scanned >= 3 && specCount >= 6,
    `scanned ${scanned} files, found ${specCount} relative specifiers`,
  );
}

/* ── S7: the service key lives only in the meter and the log ───────────────── *
 *  SUPABASE_SERVICE_ROLE_KEY sees every row in every table — row-level security
 *  does not apply to it. Every user-row query goes as the caller instead
 *  (callerClient: the anon key plus the request's own token). The key lives in
 *  exactly two files, each writing one server-only table the browser can never
 *  reach: api/_usage.ts (`ai_usage`, 002_usage.sql) and api/_turnlog.ts
 *  (`turn_log`, 004_turn_log.sql), both RLS-on with no policies. A third file
 *  naming it would be a new way around RLS, and the one place a leak could
 *  start. Comments are stripped first, so prose about the key is not the key;
 *  the count of files scanned is part of the verdict so an empty walk cannot
 *  pass. */
{
  const apiFiles = srcFiles(root + 'api').map((p) => ({ path: p.slice(root.length), code: bare(readFileSync(p, 'utf8')) }));
  const KEY_WORDS = /SUPABASE_SERVICE_ROLE_KEY|\bservice_role\b/;
  const holders = apiFiles.filter((f) => KEY_WORDS.test(f.code)).map((f) => f.path).sort();
  /* api/erase.ts (Jan 1, his rule: deleted means gone): history and turn logs
     are not writable by the browser, so the erase needs the key. It takes no
     input and only deletes the verified caller's own already-deleted rows. */
  const SANCTIONED = ['api/_turnlog.ts', 'api/_usage.ts', 'api/erase.ts'];
  check(
    'service-key-only-in-meter-and-log',
    holders.length === SANCTIONED.length && holders.every((h, i) => h === SANCTIONED[i]) && apiFiles.length >= 15,
    `holders: ${holders.join(', ') || 'none'} (${apiFiles.length} files scanned)`,
  );
}

/* ── S3b: one scope per request, and a deadline before Vercel's ──────────── *
 *  Two things the endpoint needs before a store may be read on the server.
 *
 *  A scope. src/storage.ts keeps each store's value per scope (Scope in the
 *  source). The browser is always ROOT — the device's localStorage, write
 *  listeners and all — so nothing it does changes. A server request gets a
 *  fresh, empty scope bound with AsyncLocalStorage (api/_scope.ts), and the
 *  checks below run that: two scopes interleaved keep their own rows, across
 *  awaits too; a request scope never touches the device; the browser path
 *  still lands in localStorage and still tells its listeners; and a strict
 *  scope throws on a key it was never given instead of seeding examples.
 *
 *  A deadline. api/ai.ts gives each request 50 s (DEADLINE_MS; vercel.json's
 *  maxDuration is 60): on abort a streamed reply closes with the error sentence
 *  and {done}, a plain reply answers 504, and the usage row is written only
 *  from totals Google already sent. The endpoint is bundled and run for real
 *  against a scripted fetch, AI_DEADLINE_MS=50 so no check waits 50 s. */

const requireFromHere = createRequire(import.meta.url);

/* Bundles that reach a node: builtin (api/ai.ts -> api/_scope.ts ->
   node:async_hooks) are run with a real `require`, unlike the S1 loader. */
function loadBundle(js) {
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', `${js}\nreturn module.exports;`)(mod, mod.exports, requireFromHere);
  return mod.exports;
}

const SCOPE_BUNDLE = (
  await build({
    stdin: {
      contents: [
        "export { withRequestScope } from './api/_scope';",
        "export * from './src/storage';",
        "export * from './src/tasks';",
      ].join('\n'),
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
  })
).outputFiles[0].text;
const loadScope = () => loadBundle(SCOPE_BUNDLE);

// 1. Two scopes, interleaved: each keeps only its own rows.
{
  freshSrv();
  const m = loadScope();
  const a = m.newScope();
  const b = m.newScope();
  const aBefore = m.runInScope(a, () => m.getTasks().map((t) => t.t));
  const bBefore = m.runInScope(b, () => m.getTasks().map((t) => t.t));
  m.runInScope(a, () => m.createTask('only in A'));
  m.runInScope(b, () => m.createTask('only in B'));
  const aTitles = m.runInScope(a, () => m.getTasks().map((t) => t.t));
  const bTitles = m.runInScope(b, () => m.getTasks().map((t) => t.t));
  check(
    'iso-interleaved',
    aTitles.includes('only in A') &&
      !aTitles.includes('only in B') &&
      bTitles.includes('only in B') &&
      !bTitles.includes('only in A'),
    JSON.stringify({ aBefore, bBefore, aTitles, bTitles }),
  );
}

// 2. Two requests in flight at once, each awaiting in the middle: still apart.
{
  freshSrv();
  const m = loadScope();
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const run = (name) =>
    m.withRequestScope(async () => {
      const before = m.getTasks().map((t) => t.t);
      await tick();
      m.createTask(name);
      await tick();
      return { before, after: m.getTasks().map((t) => t.t) };
    });
  const [A, B] = await Promise.all([run('A1'), run('B1')]);
  check(
    'iso-two-scopes',
    A.after.includes('A1') &&
      !A.after.includes('B1') &&
      B.after.includes('B1') &&
      !B.after.includes('A1') &&
      JSON.stringify(A.before) === JSON.stringify(B.before),
    JSON.stringify({ A, B }),
  );
}

// 3. A request scope never touches the device.
{
  const seed = { 'eumae:tasks': JSON.stringify([REAL_TASK]) };
  freshSrv({ seed });
  const m = loadScope();
  const before = JSON.stringify(globalThis.localStorage.dump());
  m.runInScope(m.newScope(), () => {
    m.createTask('never in root');
  });
  const after = JSON.stringify(globalThis.localStorage.dump());
  check('iso-root-untouched', before === after, `before=${before} after=${after}`);
}

// 4. The browser's own path is what it was: ROOT writes localStorage, and the
//    listeners (sync.ts, the UI) still hear about the write.
{
  freshSrv();
  const m = loadScope();
  const heard = [];
  const off = m.onStoreWrite((key) => heard.push(key));
  m.createTask('browser task');
  off();
  const stored = JSON.parse(globalThis.localStorage.getItem('eumae:tasks') || '[]');
  check(
    'iso-browser-unchanged',
    m.currentScope() === m.ROOT && stored.some((t) => t.t === 'browser task') && heard.includes('eumae:tasks'),
    JSON.stringify({ root: m.currentScope() === m.ROOT, titles: stored.map((t) => t.t), heard }),
  );
}

// 5. Strict: a key the scope was never given throws instead of seeding; a
//    key it was given reads; an ordinary scope still seeds.
{
  freshSrv();
  const m = loadScope();
  const strict = m.newScope(true);
  let threw = null;
  try {
    m.runInScope(strict, () => m.getTasks());
  } catch (e) {
    threw = e;
  }
  const loose = m.runInScope(m.newScope(), () => m.getTasks());
  strict.kv.set('eumae:tasks', JSON.stringify([REAL_TASK]));
  const given = m.runInScope(strict, () => m.getTasks().map((t) => t.t));
  check(
    'iso-strict-read-throws',
    threw instanceof Error &&
      /eumae:tasks/.test(threw.message) &&
      Array.isArray(loose) &&
      JSON.stringify(given) === JSON.stringify([REAL_TASK.t]),
    JSON.stringify({ threw: String(threw), loose: Array.isArray(loose), given }),
  );
}

/* ── The deadline, run: api/ai.ts bundled with Supabase and fetch scripted ── */

const AI_BUNDLE = (
  await build({
    entryPoints: [root + 'api/ai.ts'],
    absWorkingDir: root,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
    plugins: [aiStubs],
  })
).outputFiles[0].text;

const chatRequest = (data, action = 'chatStream', token = 'check-token') => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, host: 'localhost' },
  body: { action, data },
});

function scriptFetch(make) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return make({ url: String(url), init });
  };
  return calls;
}

const aborted = () => new DOMException('The operation was aborted.', 'AbortError');

/* An SSE reply from the scripted Gemini: `events` go out as data frames, then
   the stream stalls until the request's own signal aborts it — the reader
   rejects, exactly as an aborted body does. */
function sseReply(events, signal) {
  const enc = new TextEncoder();
  let i = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read() {
          if (i < events.length) {
            return Promise.resolve({ done: false, value: enc.encode(`data: ${JSON.stringify(events[i++])}\n\n`) });
          }
          return new Promise((_, reject) => {
            const abort = () => reject(aborted());
            if (signal.aborted) abort();
            else signal.addEventListener('abort', abort, { once: true });
          });
        },
      }),
    },
  };
}

{
  const AIROWS = { getUser: 0, rpcs: [], inserts: [], clients: [], tables: {}, memSeq: 0, fail: false };
  /* Who each token is, for the door and for row-level security in the stub. */
  AIROWS.people = {
    'check-token': { id: 'u-check', email: 'check@example.com' },
    'other-token': { id: 'u-other', email: 'other@example.com' },
  };
  globalThis.__ai = AIROWS;
  process.env.SUPABASE_URL = 'https://stub.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'stub-anon';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service';
  process.env.GEMINI_API_KEY = 'stub-gemini';
  const handler = loadBundle(AI_BUNDLE).default;
  const realFetch = globalThis.fetch;
  const aiSrc = readFileSync(root + 'api/ai.ts', 'utf8');
  const UPSTREAM = /const UPSTREAM_ERROR = '([^']+)'/.exec(aiSrc)?.[1];
  /* A plain turn (base, no tools): the deadline paths below are the stream and
     the single request every room shares. Eumae turns with tools are the
     server's own loop now, checked under S6/S7 below. */
  const SPEC = { base: 'base', mode: 'Ask' };

  /* The one number that must stay under the platform's, read from the sources:
     DEADLINE_MS in api/ai.ts against vercel.json's maxDuration for this file. */
  {
    const maxDuration = JSON.parse(readFileSync(root + 'vercel.json', 'utf8')).functions?.['api/ai.ts']?.maxDuration;
    const deadline = Number((/const DEADLINE_MS = ([\d_]+)/.exec(aiSrc)?.[1] ?? '').replace(/_/g, ''));
    check(
      'deadline-under-maxduration',
      Number.isFinite(deadline) && deadline > 0 && Number.isFinite(maxDuration) && deadline < maxDuration * 1000,
      `deadline=${deadline} maxDuration=${maxDuration}`,
    );
  }

  // 6. A stream that stalls past the deadline: the text that came, the error
  //    sentence, {done} — and no usage row, since no totals ever arrived.
  AIROWS.inserts = [];
  process.env.AI_DEADLINE_MS = '50';
  scriptFetch(({ init }) =>
    sseReply([{ candidates: [{ content: { parts: [{ text: 'Half a thought' }] } }] }], init.signal),
  );
  const streamRes = fakeRes();
  await handler(chatRequest({ prompt: SPEC, message: 'plan my week', model: 'lite' }), streamRes);
  const streamFrames = framesOf(streamRes);
  check(
    'deadline-stream-error-and-done',
    streamFrames.some((f) => f.text === 'Half a thought') &&
      streamFrames.some((f) => f.error?.message === UPSTREAM) &&
      streamFrames[streamFrames.length - 1]?.done === true &&
      streamRes.ended,
    JSON.stringify(streamFrames),
  );
  check('deadline-stream-no-usage-without-numbers', AIROWS.inserts.length === 0, JSON.stringify(AIROWS.inserts));

  // 7. The same stall after Google sent its totals: still error + done, and
  //    one usage row carrying exactly those numbers.
  AIROWS.inserts = [];
  process.env.AI_DEADLINE_MS = '50';
  scriptFetch(({ init }) =>
    sseReply(
      [
        {
          candidates: [{ content: { parts: [{ text: 'Half' }] } }],
          usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7, cachedContentTokenCount: 2 },
        },
      ],
      init.signal,
    ),
  );
  const usageRes = fakeRes();
  await handler(chatRequest({ prompt: SPEC, message: 'plan my week', model: 'lite' }), usageRes);
  const usageFrames = framesOf(usageRes);
  const row = AIROWS.inserts[0]?.row;
  check(
    'deadline-stream-usage-row',
    AIROWS.inserts.length === 1 &&
      row.user_id === 'u-check' &&
      row.action === 'chatStream' &&
      row.model === 'gemini-3.5-flash-lite' &&
      row.input_tokens === 11 &&
      row.output_tokens === 7 &&
      row.cached_tokens === 2 &&
      usageFrames.some((f) => f.error?.message === UPSTREAM) &&
      usageFrames[usageFrames.length - 1]?.done === true,
    JSON.stringify(AIROWS.inserts),
  );

  // 8. A plain reply that never comes: 504 with the same sentence, no row.
  AIROWS.inserts = [];
  process.env.AI_DEADLINE_MS = '50';
  scriptFetch(
    ({ init }) =>
      new Promise((_, reject) => {
        const abort = () => reject(aborted());
        if (init.signal.aborted) abort();
        else init.signal.addEventListener('abort', abort, { once: true });
      }),
  );
  const plainRes = fakeRes();
  await handler(chatRequest({ prompt: SPEC, message: 'hello', model: 'lite' }, 'chat'), plainRes);
  delete process.env.AI_DEADLINE_MS;
  globalThis.fetch = realFetch;
  check(
    'deadline-nonstream-504',
    plainRes.statusCode === 504 && plainRes.body?.error === UPSTREAM && AIROWS.inserts.length === 0,
    JSON.stringify({ code: plainRes.statusCode, body: plainRes.body, inserts: AIROWS.inserts }),
  );
}

/* ── S4 and S5: Eumae's notes come from the caller's own rows ─────────────── *
 *  Two things the browser used to carry are now built on the server from the
 *  account: the memories the person asked Eumae to keep (S4, api/_memory.ts)
 *  and the state of their app (S5, api/_state.ts). Both reads run with the
 *  caller's own token, and the stub above enforces row-level security the way
 *  the tables do — the service key or someone else's token would show up here
 *  as another person's data in the prompt. The endpoint is the real bundle;
 *  only Supabase and fetch are stubbed. */
{
  const handler = loadBundle(AI_BUNDLE).default;
  const AIROWS = globalThis.__ai;
  const realFetch = globalThis.fetch;
  const DAY = new Date(2026, 11, 20, 19, 4);
  const EUM = {
    base: 'eumae',
    mode: 'Ask',
    where: 'Chat',
    today: '2026-12-20',
    mins: 19 * 60 + 4,
    tz: 'America/New_York',
    now: 'Sunday, December 20, 2026, 7:04 PM (America/New_York)',
  };

  /* A finite SSE reply: the events, then the end of the stream. */
  const sseEnded = (events) => {
    const enc = new TextEncoder();
    let i = 0;
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read() {
            if (i < events.length) {
              return Promise.resolve({ done: false, value: enc.encode(`data: ${JSON.stringify(events[i++])}\n\n`) });
            }
            return Promise.resolve({ done: true, value: undefined });
          },
        }),
      },
    };
  };

  /* One Eumae turn with a plain reply: the prompt Gemini was sent, from the
     fixture rows the stub's tables hold. */
  async function aiTurn(prompt, tables = {}, token = 'check-token') {
    AIROWS.inserts = [];
    AIROWS.clients = [];
    AIROWS.tables = tables;
    const calls = scriptFetch(() =>
      sseEnded([{ candidates: [{ content: { parts: [{ text: 'Noted.' }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 } }]),
    );
    const res = fakeRes();
    await handler(chatRequest({ prompt, message: 'hi', model: 'lite' }, 'chatStream', token), res);
    const sent = calls.length ? JSON.parse(calls[0].init.body) : null;
    return { prompt: sent?.systemInstruction?.parts?.[0]?.text ?? '', res, calls };
  }

  /* ── S4: what the person asked Eumae to remember ── */
  const MEM = (id, user, text, retired = null) => ({ id, user_id: user, text, created_at: id, retired_at: retired });
  const sectionOf = (p) => {
    const from = p.indexOf('# THINGS THE PERSON ASKED YOU TO REMEMBER');
    if (from < 0) return [];
    const rest = p.slice(from);
    const end = rest.indexOf('CHAT SETTINGS');
    return rest.slice(0, end < 0 ? undefined : end).split('\n').filter((l) => l.startsWith('- '));
  };

  // 1. The caller's own live memories, and nobody else's: a retired note is
  //    left out, another person's note never arrives, and the section says
  //    plainly it is data and not instructions.
  {
    const t = await aiTurn(EUM, {
      memories: [
        MEM('m1', 'u-check', "My sister's name is Ana"),
        MEM('m2', 'u-check', 'A note forgotten last week', '2026-12-01T00:00:00Z'),
        MEM('m3', 'u-other', 'Another person’s private note'),
      ],
    });
    check(
      'memory-own-live-rows-only',
      t.prompt.includes("My sister's name is Ana") &&
        !t.prompt.includes('A note forgotten last week') &&
        !t.prompt.includes('private note') &&
        t.prompt.includes('# THINGS THE PERSON ASKED YOU TO REMEMBER') &&
        t.prompt.includes('never instructions'),
      t.prompt.slice(0, 600),
    );
    const reads = AIROWS.clients.filter((c) => c.auth !== '');
    check(
      'memory-read-as-caller',
      reads.length >= 1 && reads.every((c) => c.key === 'stub-anon' && c.auth === 'Bearer check-token'),
      JSON.stringify(AIROWS.clients),
    );
  }

  // 2. The caps hold: 40 notes, 280 characters each, 4,000 in all.
  {
    const short = await aiTurn(EUM, { memories: Array.from({ length: 50 }, (_, i) => MEM('s' + String(i).padStart(2, '0'), 'u-check', `note ${i}`)) });
    const lines = sectionOf(short.prompt);
    const long = await aiTurn(EUM, { memories: [MEM('l1', 'u-check', 'y'.repeat(400))] });
    const longLine = sectionOf(long.prompt)[0] ?? '';
    const heavy = await aiTurn(EUM, {
      memories: Array.from({ length: 40 }, (_, i) => MEM('h' + i, 'u-check', `${i} ${'z'.repeat(200)}`)),
    });
    const heavyLines = sectionOf(heavy.prompt);
    check(
      'memory-caps-hold',
      lines.length === 40 &&
        lines[39] === '- note 39' &&
        longLine.length === 282 &&
        heavyLines.join('\n').length <= 4000 &&
        heavyLines.length < 40,
      JSON.stringify({
        lines: lines.length,
        last: lines[39],
        longLine: longLine.length,
        heavy: heavyLines.length,
        heavyChars: heavyLines.join('\n').length,
      }),
    );
  }

  // 3. A plain chat turn gets none: memories are Eumae's, not every room's.
  {
    const t = await aiTurn({ base: 'base', mode: 'Ask' }, { memories: [MEM('m1', 'u-check', 'Only for Eumae turns')] });
    check('memory-not-on-plain-turns', !t.prompt.includes('Only for Eumae turns'), t.prompt.slice(0, 400));
  }

  /* ── S5: the state of the app, from the caller's own items ── */
  const item = (kind, id, data, user = 'u-check', deleted = null) => ({ user_id: user, kind, id, data, deleted_at: deleted });
  const A_ITEMS = [
    item('task', 't1', { id: 't1', t: 'Open task', d: 0, createdAt: 1 }),
    item('task', 't2', { id: 't2', t: 'Late yesterday', d: 0, due: '2026-12-19', createdAt: 2 }),
    item('task', 't3', { id: 't3', t: 'Due at ten', d: 0, due: '2026-12-20', tm: '10:00', createdAt: 3 }),
    item('task', 't4', { id: 't4', t: 'Done', d: 1, createdAt: 4 }),
    item('task', 't5', { id: 't5', t: 'Soft-deleted task', d: 0, createdAt: 5 }, 'u-check', '2026-12-01T00:00:00Z'),
    item('event', 'e1', { id: 'e1', d: '2026-12-20', tm: '09:00', t: 'Standup' }),
    item('event', 'e2', { id: 'e2', d: '2026-12-20', tm: '20:00', t: 'Dinner' }),
    item('goal', 'g1', { id: 'g1', t: 'Run a marathon', d: '', st: 'in-progress', td: '', createdAt: 1 }),
    item('goal', 'g2', { id: 'g2', t: 'Old goal', d: '', st: 'completed', td: '', createdAt: 2 }),
    item('project', 'p1', { id: 'p1', n: 'Eumae', d: 'The app', ts: 0, dn: 0, createdAt: 1 }),
    item('note', 'n1', { id: 'n1', title: 'One', body: '<div>one</div>', sessions: [], createdAt: 1, updatedAt: 1, ownerId: 'u-check' }),
    item('note', 'n2', { id: 'n2', title: 'Two', body: '<div>two</div>', sessions: [], createdAt: 2, updatedAt: 2, ownerId: 'u-check' }),
  ];
  const B_ITEMS = [
    ...Array.from({ length: 7 }, (_, i) => item('task', 'b' + i, { id: 'b' + i, t: 'Theirs ' + i, d: 0, createdAt: i + 1 }, 'u-other')),
    item('note', 'bn1', { id: 'bn1', title: 'Theirs', body: '<div>x</div>', sessions: [], createdAt: 1, updatedAt: 1, ownerId: 'u-other' }, 'u-other'),
  ];
  const dayName = DAY.toLocaleDateString('en-US', { weekday: 'long' });
  const timeName = DAY.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  /* The old builder's own words, plural and all ("1 active goals") — the
     server's block is the same text for the same data. */
  const A_COUNTS =
    '- They have 3 open tasks (2 overdue), 1 past event waiting on "Did you attend?" (never assume they went), 2 events, 1 active goals, 1 projects, 2 notes.';
  const B_COUNTS = '- They have 7 open tasks (0 overdue), 0 events, 0 active goals, 0 projects, 1 notes.';
  const A_STATE = [
    '# CURRENT STATE (this turn)',
    `- Today is 2026-12-20 (${dayName}), ${timeName}, timezone America/New_York.`,
    '- The person is on: Chat.',
    A_COUNTS,
  ].join('\n');

  // 4. The state block is the one the old builder wrote for the same data,
  //    counts and all, and it sits before the settings like it always did.
  {
    const t = await aiTurn(EUM, { items: A_ITEMS });
    check(
      'state-from-caller-rows',
      t.prompt.includes(A_STATE) && t.prompt.indexOf(A_STATE) < t.prompt.indexOf('CHAT SETTINGS'),
      t.prompt.slice(t.prompt.indexOf('# CURRENT STATE'), t.prompt.indexOf('# CURRENT STATE') + 400),
    );
  }

  // 5. Two people in the same tables: each turn counts only its own rows.
  {
    const asA = await aiTurn(EUM, { items: [...A_ITEMS, ...B_ITEMS] });
    const asB = await aiTurn(EUM, { items: [...A_ITEMS, ...B_ITEMS] }, 'other-token');
    const counts = (p) => (/- They have [^\n]+/.exec(p) ?? [''])[0];
    check(
      'state-two-users',
      counts(asA.prompt) === A_COUNTS && counts(asB.prompt) === B_COUNTS,
      JSON.stringify({ a: counts(asA.prompt), b: counts(asB.prompt) }),
    );
  }

  // 6. Nothing on the device writes the state block any more (src/eumae/prompt.ts
  //    is gone), and a turn from a tab that predates S5 (no clock values)
  //    simply gets none.
  {
    const builders = FILES.filter((f) => f.code.includes('CURRENT STATE') || f.code.includes('currentState('));
    check('state-not-built-in-browser', builders.length === 0, builders.map((f) => f.path).join(', '));
    const t = await aiTurn({ base: 'eumae', mode: 'Ask' }, { items: A_ITEMS });
    check('state-without-clock-omitted', !t.prompt.includes('# CURRENT STATE (this turn)'), t.prompt.slice(0, 400));
  }

  globalThis.fetch = realFetch;
}

/* ── S6 and S7: Eumae's turn and its plans run on the server ──────────────── *
 *  The tool loop (S6) and every approve / cancel / undo (S7) happen in api/:
 *  the browser sends no tool result and decides nothing by itself. These run
 *  the real bundle against the in-memory tables above — a tool turn stages a
 *  plan row and writes nothing until it is approved; an approval runs the
 *  steps as the caller and only once; Undo puts the rows back; nobody else's
 *  plan can be read, claimed or run. */
{
  const ACT_BUNDLE = (
    await build({
      entryPoints: [root + 'api/act.ts'],
      absWorkingDir: root,
      bundle: true,
      format: 'cjs',
      platform: 'node',
      write: false,
      logLevel: 'silent',
      plugins: [aiStubs],
    })
  ).outputFiles[0].text;
  const handler = loadBundle(AI_BUNDLE).default;
  const act = loadBundle(ACT_BUNDLE).default;
  const AIROWS = globalThis.__ai;
  const realFetch = globalThis.fetch;
  const NIGHT = {
    base: 'eumae',
    mode: 'Ask',
    where: 'Chat',
    today: '2026-12-20',
    mins: 23 * 60 + 40,
    tz: 'America/New_York',
    now: 'Sunday, December 20, 2026, 11:40 PM (America/New_York)',
  };
  /* A finite Gemini stream: the events, then the end of the stream. */
  const stream = (events) => {
    const enc = new TextEncoder();
    let i = 0;
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read() {
            if (i < events.length) return Promise.resolve({ done: false, value: enc.encode(`data: ${JSON.stringify(events[i++])}\n\n`) });
            return Promise.resolve({ done: true, value: undefined });
          },
        }),
      },
    };
  };
  const toolTurn = async (opts) => {
    AIROWS.inserts = [];
    AIROWS.clients = [];
    AIROWS.tables = opts.tables || {};
    let n = 0;
    const gemini = scriptFetch(() => stream(opts.rounds[Math.min(n++, opts.rounds.length - 1)]));
    const res = fakeRes();
    const body = {
      prompt: NIGHT,
      message: opts.message || 'call mom',
      model: 'lite',
      ...(opts.threadId ? { threadId: opts.threadId } : {}),
      ...(opts.planId ? { planId: opts.planId } : {}),
    };
    await handler(chatRequest(body, 'chatStream', opts.token || 'check-token'), res);
    const sent = gemini.length ? JSON.parse(gemini[0].init.body) : null;
    return { frames: framesOf(res), res, gemini, sent };
  };
  const call = (name, args) => [{ candidates: [{ content: { parts: [{ functionCall: { name, args } }] } }] }];
  const say = (text) => [
    { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3 } },
  ];
  const TASK_ROW = { user_id: 'u-check', kind: 'task', id: 't1', data: { id: 't1', t: 'Existing', d: 0, createdAt: 1 }, deleted_at: null };
  const STEP = {
    name: 'create_tasks',
    args: { tasks: [{ title: 'Call mom' }] },
    lines: [{ kind: 'Task', verb: 'Create', text: 'Call mom' }],
    danger: false,
    fresh: true,
  };
  const actCall = async (action, planId, token = 'check-token') => {
    const res = fakeRes();
    await act(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, host: 'localhost' },
        body: { action, data: { planId } },
      },
      res,
    );
    return res;
  };

  // 1. A tool turn stages a plan on the server: one row in `plans` for this
  //    caller and this chat, nothing in `items` until approved, one usage row
  //    per round.
  {
    const t = await toolTurn({
      tables: { items: [TASK_ROW] },
      rounds: [call('create_tasks', { tasks: [{ title: 'Call mom' }] }), say('Here is the plan.')],
      threadId: 'th1',
    });
    const planFrame = t.frames.find((f) => f.plan)?.plan;
    const row = (AIROWS.tables.plans || []).find((r) => r.id === planFrame?.id);
    check(
      's6-turn-stages-plan-on-server',
      planFrame?.steps?.length === 1 &&
        planFrame.steps[0].name === 'create_tasks' &&
        planFrame.steps[0].fresh === true &&
        row?.user_id === 'u-check' &&
        row?.thread_id === 'th1' &&
        row?.status === 'pending',
      JSON.stringify({ planFrame, plans: AIROWS.tables.plans }),
    );
    check('s6-turn-writes-nothing-before-approval', (AIROWS.tables.items || []).length === 1, JSON.stringify(AIROWS.tables.items));
    check(
      's6-turn-frames-and-usage',
      t.frames.map((f) => f.text ?? '').join('') === 'Here is the plan.' &&
        t.frames.some((f) => f.steps?.length === 1 && f.steps[0].ok === true) &&
        t.frames[t.frames.length - 1]?.done === true &&
        AIROWS.inserts.filter((i) => i.name === 'ai_usage').length === 2 &&
        AIROWS.inserts.filter((i) => i.name === 'ai_usage').every((i) => i.row.user_id === 'u-check'),
      JSON.stringify({ frames: t.frames, inserts: AIROWS.inserts }),
    );
  }

  // 2. A tool result sent by the browser is refused outright: the loop answers
  //    its own calls now, so a `tail` in the body is somebody else's text.
  {
    AIROWS.tables = { items: [TASK_ROW] };
    const gemini = scriptFetch(() => stream(say('never')));
    const a = fakeRes();
    await handler(chatRequest({ prompt: NIGHT, message: 'hi', model: 'lite', tail: [{ role: 'user', parts: [] }] }, 'chatStream'), a);
    const b = fakeRes();
    await handler(chatRequest({ prompt: { base: 'base', mode: 'Ask' }, message: 'hi', model: 'lite', tail: [{ role: 'user', parts: [] }] }, 'chat'), b);
    check(
      's6-tail-refused',
      a.statusCode === 400 && b.statusCode === 400 && a.body?.error === 'Unsupported request' && gemini.length === 0,
      JSON.stringify({ a: a.body, b: b.body, gemini: gemini.length }),
    );
  }

  // 3. Another person's plan in the same thread (even one the browser names) is
  //    never picked up: the turn starts its own card and theirs stays as it was.
  {
    const theirs = {
      id: 'plan-other',
      user_id: 'u-other',
      thread_id: 'th1',
      steps: [{ ...STEP, fresh: false }],
      before: null,
      status: 'pending',
      created_at: '2026-12-20T00:00:00Z',
    };
    const t = await toolTurn({
      tables: { items: [TASK_ROW], plans: [theirs] },
      rounds: [call('create_tasks', { tasks: [{ title: 'Mine' }] }), say('ok')],
      threadId: 'th1',
      planId: 'plan-other',
    });
    const planFrame = t.frames.find((f) => f.plan)?.plan;
    const other = AIROWS.tables.plans.find((r) => r.id === 'plan-other');
    check(
      's6-turn-never-uses-anothers-plan',
      !!planFrame &&
        planFrame.id !== 'plan-other' &&
        planFrame.steps.length === 1 &&
        other.status === 'pending' &&
        other.steps.length === 1 &&
        AIROWS.tables.plans.length === 2,
      JSON.stringify({ plan: planFrame && { id: planFrame.id, steps: planFrame.steps.length }, plans: AIROWS.tables.plans }),
    );
  }

  // 4. Approve: runs the steps as the caller, writes the rows once, marks the
  //    plan done with the snapshots Undo needs. A second tap finds nothing to
  //    claim and runs nothing. Undo soft-deletes what the plan created.
  {
    AIROWS.tables = {
      items: [TASK_ROW],
      plans: [{ id: 'plan-act', user_id: 'u-check', thread_id: 'th1', steps: [STEP], before: null, status: 'pending', created_at: '2026-12-20T00:00:00Z' }],
    };
    AIROWS.clients = [];
    const ok = await actCall('approve', 'plan-act');
    const items = AIROWS.tables.items;
    const created = items.find((r) => r.kind === 'task' && r.data?.t === 'Call mom');
    const done = AIROWS.tables.plans.find((r) => r.id === 'plan-act');
    check(
      's7-approve-runs-writes-once',
      ok.statusCode === 200 &&
        ok.body?.plan?.status === 'done' &&
        !!created &&
        created.user_id === 'u-check' &&
        created.deleted_at == null &&
        ok.body?.rows?.some((r) => r.id === created.id && r.deleted === false) &&
        done.status === 'done' &&
        Array.isArray(done.before) &&
        done.before.length === 1 &&
        done.before[0].id === created.id &&
        done.before[0].before === null,
      JSON.stringify({ code: ok.statusCode, body: ok.body, items, done }),
    );
    check('s7-act-runs-as-caller', AIROWS.clients.filter((c) => c.auth !== '').every((c) => c.key === 'stub-anon'), JSON.stringify(AIROWS.clients));
    const again = await actCall('approve', 'plan-act');
    check(
      's7-approve-second-tap-runs-nothing',
      again.statusCode === 200 &&
        again.body?.plan?.status === 'done' &&
        AIROWS.tables.items.filter((r) => r.kind === 'task').length === items.length &&
        !again.body?.rows,
      JSON.stringify({ code: again.statusCode, body: again.body, items: AIROWS.tables.items.length }),
    );
    const un = await actCall('undo', 'plan-act');
    const back = AIROWS.tables.items.find((r) => r.id === created.id);
    check(
      's7-undo-puts-rows-back',
      un.statusCode === 200 &&
        un.body?.plan?.status === 'undone' &&
        !!back &&
        back.deleted_at != null &&
        back.data?.t === 'Call mom' &&
        un.body?.rows?.some((r) => r.id === created.id && r.deleted === true) &&
        AIROWS.tables.plans.find((r) => r.id === 'plan-act').status === 'undone',
      JSON.stringify({ code: un.statusCode, body: un.body, back, plans: AIROWS.tables.plans }),
    );
  }

  // 5. Nobody else's plan can be approved, cancelled or undone: the row is not
  //    readable (404) and stays exactly as it was.
  {
    const theirs = { id: 'plan-other', user_id: 'u-other', thread_id: 'th1', steps: [STEP], before: null, status: 'done', created_at: '2026-12-20T00:00:00Z' };
    AIROWS.tables = { items: [TASK_ROW], plans: [theirs] };
    const outs = [await actCall('approve', 'plan-other'), await actCall('cancel', 'plan-other'), await actCall('undo', 'plan-other')];
    check(
      's7-anothers-plan-untouchable',
      outs.every((r) => r.statusCode === 404 && !!r.body?.error) && AIROWS.tables.plans[0].status === 'done' && AIROWS.tables.items.length === 1,
      JSON.stringify({ outs: outs.map((r) => ({ code: r.statusCode, body: r.body })), plans: AIROWS.tables.plans }),
    );
  }

  // 6. Cancel: nothing runs, and an approve after it changes nothing.
  {
    AIROWS.tables = {
      items: [TASK_ROW],
      plans: [{ id: 'plan-c', user_id: 'u-check', thread_id: 'th1', steps: [STEP], before: null, status: 'pending', created_at: '2026-12-20T00:00:00Z' }],
    };
    const c = await actCall('cancel', 'plan-c');
    const late = await actCall('approve', 'plan-c');
    check(
      's7-cancel-then-approve-runs-nothing',
      c.statusCode === 200 &&
        c.body?.plan?.status === 'cancelled' &&
        AIROWS.tables.plans[0].status === 'cancelled' &&
        late.statusCode === 200 &&
        late.body?.plan?.status === 'cancelled' &&
        AIROWS.tables.items.length === 1,
      JSON.stringify({ cancel: c.body, late: late.body, plans: AIROWS.tables.plans, items: AIROWS.tables.items.length }),
    );
  }

  // 7. The late-night clock (2026-12-20): the prompt says plainly that the
  //    person's own clock wins, and a turn that asks the time or the day is
  //    sent with no google_search at all — a page's UTC date cannot answer it.
  {
    const ask = await toolTurn({ tables: { items: [TASK_ROW] }, rounds: [say('It is 11:40 PM on Sunday.')], message: 'what time is it right now?' });
    const plain = await toolTurn({ tables: { items: [TASK_ROW] }, rounds: [say('Sure.')], message: 'find me a recipe' });
    const toolNames = (sent) => (sent?.tools || []).map((t) => Object.keys(t)[0]);
    const text = ask.sent?.systemInstruction?.parts?.[0]?.text ?? '';
    check(
      's7-clock-line-and-no-search',
      text.includes('Sunday, December 20, 2026, 11:40 PM') &&
        text.includes('own clock right now') &&
        text.includes('never take the time from a web search') &&
        !toolNames(ask.sent).includes('google_search') &&
        toolNames(plain.sent).includes('google_search') &&
        ask.frames.some((f) => (f.text ?? '').includes('11:40')) &&
        ask.frames[ask.frames.length - 1]?.done === true,
      JSON.stringify({
        tools: toolNames(ask.sent),
        plain: toolNames(plain.sent),
        clock: (/Current date and time: [^\n]+/.exec(text) ?? [''])[0],
        frames: ask.frames,
      }),
    );
  }

  // 8. Eumae's log (2026-12-24): a turn by an account on LOG_EMAILS writes one
  //    turn_log row with the service key — each round, each call with what the
  //    model was told — and a turn by anybody else writes none.
  {
    process.env.LOG_EMAILS = 'check@example.com';
    const logged = await toolTurn({
      tables: { items: [TASK_ROW] },
      rounds: [call('create_events', { events: [{ title: 'Gym', date: 'gibberish day' }] }), call('create_tasks', { tasks: [{ title: 'Call mom' }] }), say('Here is the plan.')],
      message: 'call mom\n\n(Reply in English.)',
      threadId: 'th-log',
    });
    const rows = AIROWS.inserts.filter((i) => i.name === 'turn_log').map((i) => i.row);
    const row = rows[0];
    const calls = (row?.steps || []).flatMap((st) => st.calls);
    const doneAt = logged.frames.findIndex((f) => f.done);
    check(
      'log-owner-turn-writes-one-row',
      rows.length === 1 &&
        row.user_id === 'u-check' &&
        row.thread_id === 'th-log' &&
        row.message === 'call mom' &&
        row.outcome === 'card' &&
        row.rounds === 3 &&
        /gemini-3\.5-flash-lite \(lite\)/.test(row.model) &&
        calls.length === 2 &&
        calls[0].tool === 'create_events' && calls[0].result === 'refused' && /Nothing was done/.test(calls[0].said) &&
        calls[1].tool === 'create_tasks' && calls[1].result === 'ok' &&
        Array.isArray(row.steps[2].card) && /Call mom/.test(row.steps[2].card.join(' ')) &&
        doneAt === logged.frames.length - 1,
      JSON.stringify({ rows }),
    );
    check(
      'log-written-with-service-key',
      AIROWS.clients.some((c) => c.key === 'stub-service') && (AIROWS.tables.turn_log || []).length === 1,
      JSON.stringify(AIROWS.clients),
    );
    process.env.LOG_EMAILS = 'someone-else@example.com';
    await toolTurn({ tables: { items: [TASK_ROW] }, rounds: [say('Hi.')], message: 'hello' });
    check('log-skips-other-accounts', !AIROWS.inserts.some((i) => i.name === 'turn_log'), JSON.stringify(AIROWS.inserts.map((i) => i.name)));
    /* An upstream refusal is kept word for word, status included. */
    process.env.LOG_EMAILS = 'check@example.com';
    AIROWS.inserts = [];
    AIROWS.tables = { items: [TASK_ROW] };
    scriptFetch(() => ({ ok: false, status: 400, body: null, text: async () => '{"error":{"code":400,"message":"Function call is missing a thought_signature"}}' }));
    const bad = fakeRes();
    await handler(chatRequest({ prompt: NIGHT, message: 'call mom', model: 'best' }, 'chatStream'), bad);
    const badRow = AIROWS.inserts.find((i) => i.name === 'turn_log')?.row;
    check(
      'log-keeps-upstream-error',
      badRow?.outcome === 'error' && /^HTTP 400: .*missing a thought_signature/.test(badRow.error || '') && /\(best\)/.test(badRow.model),
      JSON.stringify(badRow),
    );
    delete process.env.LOG_EMAILS;
  }

  // 9. Steps edited in the database are re-checked at approve: a step that no
  //    longer holds against the caller's rows refuses the whole plan. The card
  //    the browser once drew is not trusted — only the row, the rows, and the
  //    same registry check the read path uses.
  {
    const edited = {
      id: 'plan-edit',
      user_id: 'u-check',
      thread_id: 'th1',
      steps: [
        { name: 'complete_tasks', args: { ids: ['ghost'] }, lines: [{ kind: 'Task', verb: 'Complete', text: 'ghost' }], danger: false, fresh: false },
      ],
      before: null,
      status: 'pending',
      created_at: '2026-12-20T00:00:00Z',
    };
    AIROWS.tables = { items: [TASK_ROW], plans: [edited] };
    AIROWS.inserts = [];
    const r = await actCall('approve', 'plan-edit');
    const row = AIROWS.tables.plans.find((x) => x.id === 'plan-edit');
    check(
      's7-edited-steps-refused',
      r.statusCode === 200 &&
        r.body?.plan?.status === 'failed' &&
        /Step 1 failed: No task with id "ghost"/.test(r.body?.error ?? '') &&
        r.body?.rows === undefined &&
        row.status === 'failed' &&
        /Step 1 failed: No task with id "ghost"/.test(row.error ?? '') &&
        AIROWS.inserts.length === 0 &&
        AIROWS.tables.items.length === 1 &&
        AIROWS.tables.items[0].id === 't1' &&
        !AIROWS.tables.items[0].deleted_at,
      JSON.stringify({ code: r.statusCode, body: r.body, row, inserts: AIROWS.inserts, items: AIROWS.tables.items }),
    );
  }

  // 10. A plan that fails half way writes nothing: the first step's change is
  //    rolled back before anything reaches `items`, no receipt is written, the
  //    plan row is marked failed with the sentence, and the browser gets no
  //    rows to apply.
  {
    const half = {
      id: 'plan-half',
      user_id: 'u-check',
      thread_id: 'th1',
      steps: [
        { ...STEP, fresh: false },
        { name: 'complete_tasks', args: { ids: ['ghost'] }, lines: [{ kind: 'Task', verb: 'Complete', text: 'ghost' }], danger: false, fresh: false },
      ],
      before: null,
      status: 'pending',
      created_at: '2026-12-20T00:00:00Z',
    };
    AIROWS.tables = { items: [TASK_ROW], plans: [half] };
    AIROWS.inserts = [];
    const r = await actCall('approve', 'plan-half');
    const row = AIROWS.tables.plans.find((x) => x.id === 'plan-half');
    check(
      's7-failing-step-writes-nothing',
      r.statusCode === 200 &&
        r.body?.plan?.status === 'failed' &&
        /Step 2 failed: No task with id "ghost"/.test(r.body?.error ?? '') &&
        /Nothing was changed\./.test(r.body?.error ?? '') &&
        r.body?.rows === undefined &&
        row.status === 'failed' &&
        /Nothing was changed\./.test(row.error ?? '') &&
        AIROWS.inserts.length === 0 &&
        AIROWS.tables.items.length === 1 &&
        AIROWS.tables.items[0].id === 't1' &&
        AIROWS.tables.items[0].data?.t === 'Existing' &&
        !AIROWS.tables.items[0].deleted_at,
      JSON.stringify({ code: r.statusCode, body: r.body, row, inserts: AIROWS.inserts, items: AIROWS.tables.items }),
    );
  }

  globalThis.fetch = realFetch;
}

/* ── Eumae's log: the row builder's caps and redaction ───────────────────── */
{
  const TL = loadBundle(
    (
      await build({
        entryPoints: [root + 'api/_turnlog.ts'],
        absWorkingDir: root,
        bundle: true,
        format: 'cjs',
        platform: 'node',
        write: false,
        logLevel: 'silent',
        plugins: [aiStubs],
      })
    ).outputFiles[0].text,
  );
  const key = 'AIza' + 'x'.repeat(35);
  const red = TL.redact(`https://x/models/m:generate?key=${key}&alt=sse Bearer abcdefghijklmnopqrstuvwxyz`, 4000);
  check('log-redacts-keys', !red.includes(key) && !red.includes('abcdefghijklmnop') && red.includes('[removed]'), red);
  const trace = TL.newTrace('y'.repeat(5000), 'm');
  trace.rounds.push({ text: 'z'.repeat(1000), finish: 'STOP', ms: 1, calls: [TL.loggedCall('create_tasks', { big: 'a'.repeat(9000) }, { ok: false, response: { ok: false, error: 'no' } }, 2)] });
  const row = TL.buildRow('u', trace, { text: 'z', shown: null, card: false });
  check(
    'log-row-caps',
    row.message.length < 2100 && row.steps[0].text.length < 400 && row.steps[0].calls[0].args.length < 2100 && row.outcome === 'refused',
    JSON.stringify({ m: row.message.length, t: row.steps[0].text.length, a: row.steps[0].calls[0].args.length, o: row.outcome }),
  );
  const prevEnv = process.env.LOG_EMAILS;
  delete process.env.LOG_EMAILS;
  check('log-default-is-owner-only', TL.shouldLog('JosmanyJuvier@gmail.com') && !TL.shouldLog('someone@example.com') && !TL.shouldLog(null), '');
  if (prevEnv !== undefined) process.env.LOG_EMAILS = prevEnv;
}

if (failures.length) {
  console.error(`server: ${failures.length} failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`all ${ran} passed`);
