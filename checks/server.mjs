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
 * (api/_usage.ts). The tool-text half of that check comes with S7.
 *
 * Exit codes: 0 everything holds, 1 something does not.
 */
import { build } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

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
 * tool-text half — what the model is told about prices — comes with S7. */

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
 * stores, the browser and React. The bundle's own input list is the proof:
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
    'src/eumae/catalog.ts',
    'src/eumae/schema.ts',
    'src/eumae/when.ts',
    'src/eumae/screen.ts',
    'src/eumae/thing.ts',
    /* S3b: api/_scope.ts imports src/storage.ts for the per-request scope. It
       imports nothing itself and touches localStorage only inside functions,
       behind a try — the server bundle only ever runs it in a request scope,
       which never reaches the device. */
    'src/storage.ts',
  ];
  const leaked = [];
  const seen = new Set();
  const reached = new Set();
  for (const entry of ['api/ai.ts', 'api/_prompts.ts']) {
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
    'server-bundle-reaches-the-screen',
    seen.has('src/eumae/screen.ts') && seen.has('src/eumae/catalog.ts') && seen.has('src/eumae/thing.ts'),
    [...seen].join(', '),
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

const AI_SUPABASE_STUB = `export function createClient() {
  const s = globalThis.__ai;
  return {
    auth: {
      async getUser() {
        s.getUser += 1;
        return { data: { user: { id: 'u-check', email: 'check@example.com', is_anonymous: false } }, error: null };
      },
    },
    async rpc(fn, args) {
      s.rpcs.push({ fn, args });
      return { data: 0, error: null };
    },
    from(name) {
      return {
        insert(row) {
          s.inserts.push({ name, row });
          return Promise.resolve({ error: null });
        },
      };
    },
  };
}`;

const aiStubs = {
  name: 'ai-stubs',
  setup(b) {
    b.onResolve({ filter: /^@supabase\/supabase-js$/ }, () => ({ path: 'supabase', namespace: 'aistub' }));
    b.onLoad({ filter: /.*/, namespace: 'aistub' }, () => ({ contents: AI_SUPABASE_STUB, loader: 'js' }));
  },
};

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

/* A res the endpoint can be handed: the calls it makes on one. */
function fakeRes() {
  const r = {
    statusCode: 200,
    headers: {},
    chunks: [],
    body: null,
    ended: false,
    setHeader(k, v) {
      r.headers[k.toLowerCase()] = v;
      return r;
    },
    status(code) {
      r.statusCode = code;
      return r;
    },
    json(obj) {
      r.body = obj;
      r.ended = true;
      return r;
    },
    write(chunk) {
      r.chunks.push(String(chunk));
      return true;
    },
    end() {
      r.ended = true;
      return r;
    },
  };
  return r;
}

const framesOf = (res) =>
  res.chunks
    .join('')
    .split('\n\n')
    .filter((s) => s.startsWith('data:'))
    .map((s) => JSON.parse(s.slice(5).trim()));

const chatRequest = (data, action = 'chatStream') => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer check-token', host: 'localhost' },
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
  const AIROWS = { getUser: 0, rpcs: [], inserts: [] };
  globalThis.__ai = AIROWS;
  process.env.SUPABASE_URL = 'https://stub.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'stub-anon';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service';
  process.env.GEMINI_API_KEY = 'stub-gemini';
  const handler = loadBundle(AI_BUNDLE).default;
  const realFetch = globalThis.fetch;
  const aiSrc = readFileSync(root + 'api/ai.ts', 'utf8');
  const UPSTREAM = /const UPSTREAM_ERROR = '([^']+)'/.exec(aiSrc)?.[1];
  const SPEC = { base: 'eumae' };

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

if (failures.length) {
  console.error(`server: ${failures.length} failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`all ${ran} passed`);
