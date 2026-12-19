#!/usr/bin/env node
/* Door check — no guests, and the door is a screen.
 *
 * The rule is one sentence: only a real, signed-in person gets into Eumae.
 * Since 2026-12-16 (Josmany's call: YC is over) it is enforced in four places
 * that share no code — the state machine in src/auth.ts, the gate in
 * src/App.tsx, verifyCaller in api/_caller.ts, and the absence of every guest
 * affordance in Settings — so each one is checked here, in the source it is
 * written in, and the parts that can be run are run.
 *
 * The state machine is run for real, the way checks/sync.mjs runs mergeKind:
 * the project's own esbuild bundles src/auth.ts with two stubs standing where
 * the outside world would be — `react` (so `useAuth` can be called and its
 * snapshot read) and `@supabase/supabase-js` (so a session can be dictated
 * instead of fetched). No network is touched. Nothing asserted here is a copy
 * of a value that lives in the source: the sources are read, and the behaviour
 * is executed.
 *
 * Exit codes: 0 everything holds, 1 something does not.
 */
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const authSrc = read('../src/auth.ts');
const appSrc = read('../src/App.tsx');
const signInSrc = read('../src/components/SignIn.tsx');
const settingsSrc = read('../src/components/settings/Settings.tsx');
const apiSrc = read('../api/ai.ts');
/* verifyCaller moved out of api/ai.ts on 2026-12-16, when /api/usage needed
   the same door. The verdict reads it where it lives now; api/ai.ts still
   holds the 401 it becomes. */
const callerSrc = read('../api/_caller.ts');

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

const has = (text, needles) => needles.filter((n) => text.includes(n));
/* Comments stripped, so prose about what used to be there does not count as
   code that is still there. Crude on purpose: these files hold no `/*` inside
   strings. */
const bare = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
/* A function's body: from its first line to the next line that is just `}`. */
const sliceFn = (text, start) => {
  const i = text.indexOf(start);
  if (i < 0) return null;
  const end = text.indexOf('\n}', i);
  return end < 0 ? null : text.slice(i, end + 2);
};

/* ── The source verdicts ─────────────────────────────────────────────────── */

{
  // 1. auth.ts no longer creates guests, and offers no door for one.
  const gone = has(bare(authSrc), ['signInAnonymously', 'signInGuest', 'keepAccount']);
  check('auth-has-no-guest-api', gone.length === 0, gone.join(', '));

  // 2. A guest is named for what it is — the library's flag, and an email.
  check(
    'auth-names-a-guest',
    authSrc.includes('user.is_anonymous === true || !user.email') && authSrc.includes('function isGuest('),
    '',
  );

  // 3. The sign-in screen offers the three real ways in, and no guest door.
  const screenCode = bare(signInSrc);
  const ways = has(screenCode, ['signIn(', 'createAccount(', 'emailLink(']);
  check('signin-screen-has-three-ways', ways.length === 3, ways.join(', '));
  const guestOnScreen = has(screenCode.toLowerCase(), ['guest', 'anonymous']);
  check('signin-screen-has-no-guest', guestOnScreen.length === 0, guestOnScreen.join(', '));
  check('signin-screen-is-the-gates-screen', appSrc.includes("import SignIn from './components/SignIn';"), '');
}

{
  // 4. The gate: App's default export answers the sign-in screen for anyone
  //    who is not signed in, and only then returns the shell.
  const gate = appSrc.indexOf("account.status !== 'signed-in'");
  const signIn = appSrc.indexOf('return <SignIn account={account} />;');
  const shell = appSrc.indexOf('return <Shell />;');
  check('app-gates-on-signed-in', gate > 0 && signIn > gate && shell > signIn, `${gate} ${signIn} ${shell}`);
  check(
    'shell-is-behind-the-gate',
    /export default function App\(\)/.test(appSrc) && /function Shell\(\)/.test(appSrc),
    '',
  );
}

{
  // 5. The server: verifyCaller refuses an anonymous token and one with no
  //    email, with the same null that becomes the existing 401.
  const fn = sliceFn(callerSrc, 'async function verifyCaller');
  check(
    'server-refuses-a-guest',
    fn !== null &&
      fn.includes('getUser(token)') &&
      /if \(user\.is_anonymous === true \|\| !user\.email\) return null;/.test(fn),
    fn ? '' : 'verifyCaller not found',
  );
  check('server-answers-401', apiSrc.includes("res.status(401).json({ error: 'Sign in required' })"), '');
}

{
  // 6. Settings: every guest affordance is gone from the code, not just the
  //    copy, and the pane it keeps is the signed-in one.
  const code = bare(settingsSrc);
  const gone = has(code, [
    'signInGuest',
    'keepAccount',
    'account.guest',
    'Continue as guest',
    'Keep this work',
    'signInAnonymously',
    'signIn(',
    'createAccount(',
    'emailLink(',
  ]);
  check('settings-has-no-guest', gone.length === 0, gone.join(', '));
  check('settings-signs-out', code.includes('signOutUser') && code.includes('onClick={signOut}'), '');
}

/* ── The state machine, run ──────────────────────────────────────────────── */

/* What the stubs share with the tests. A plain object on globalThis, because
   the bundled module runs inside a `new Function` body and reaches nothing
   else in this file. */
const DOOR = {};
globalThis.__door = DOOR;
globalThis.window = { location: { origin: 'https://app.example' } };

const REACT_STUB = `export function useSyncExternalStore(sub, get) {
  globalThis.__door.snapshot = get;
  return get();
}
export function useEffect(fn) {
  globalThis.__door.effect = fn;
}`;

const SUPABASE_STUB = `export function createClient() {
  const d = globalThis.__door;
  return {
    auth: {
      onAuthStateChange(cb) {
        d.onAuth = cb;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async getSession() {
        return { data: { session: d.session } };
      },
      async signOut() {
        d.signOuts += 1;
        return { error: null };
      },
      async signInWithPassword(args) {
        d.signInArgs = args;
        return d.signInResult;
      },
      async signUp(args) {
        d.signUpArgs = args;
        return d.signUpResult;
      },
      async signInWithOtp(args) {
        d.otpArgs = args;
        return d.otpResult;
      },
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

/* One fresh copy of the module per scenario: its state is module scope, which
   is the point of auth.ts and the thing these tests have to start clean. */
async function loadAuth(configured = true) {
  const r = await build({
    entryPoints: [fileURLToPath(new URL('../src/auth.ts', import.meta.url))],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
    plugins: [stubs],
    define: {
      'import.meta.env': JSON.stringify(
        configured ? { VITE_SUPABASE_URL: 'https://stub.supabase.co', VITE_SUPABASE_ANON_KEY: 'stub-key' } : {},
      ),
    },
  });
  const js = r.outputFiles[0].text;
  const mod = { exports: {} };
  new Function('module', 'exports', `${js}\nreturn module.exports;`)(mod, mod.exports);
  return mod.exports;
}

const freshDoor = () =>
  Object.assign(DOOR, {
    session: null,
    signOuts: 0,
    onAuth: null,
    snapshot: null,
    effect: null,
    signInArgs: null,
    signInResult: null,
    signUpArgs: null,
    signUpResult: null,
    otpArgs: null,
    otpResult: null,
  });

/* The effect `useAuth` registers is `void begin()`, which walks a few awaited
   steps; let them all land before reading. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

const guest = { access_token: 'tok-guest', user: { id: 'u-guest', email: null, is_anonymous: true } };
const noEmail = { access_token: 'tok-x', user: { id: 'u-x', email: '' } };
const real = {
  access_token: 'tok-real',
  user: { id: 'u-real', email: 'real@example.com', is_anonymous: false },
};

// 7. A build with no project says so, and offers no way in at all.
{
  freshDoor();
  const a = await loadAuth(false);
  const s0 = a.useAuth();
  const tok = await a.accessToken();
  const said = await a.signIn('real@example.com', 'pw');
  check(
    'unconfigured-says-so',
    s0.status === 'unconfigured' && tok === null && said === 'This build has no sign-in configured.' && DOOR.signInArgs === null,
    `${s0.status} / ${tok} / ${said}`,
  );
}

// 8. The honest start: checking, then signed out when nothing is stored.
{
  freshDoor();
  const a = await loadAuth();
  const s0 = a.useAuth();
  check('starts-checking', s0.status === 'checking' && s0.email === null, s0.status);
  DOOR.effect();
  await settle();
  const s1 = DOOR.snapshot();
  check('no-session-signed-out', s1.status === 'signed-out' && s1.email === null, JSON.stringify(s1));
  const tok = await a.accessToken();
  check('no-session-no-token', tok === null && DOOR.signOuts === 0, String(tok));
}

// 9. A guest session left by the old build is evicted at start, not believed.
{
  freshDoor();
  DOOR.session = guest;
  const a = await loadAuth();
  a.useAuth();
  DOOR.effect();
  await settle();
  const s1 = DOOR.snapshot();
  check(
    'leftover-guest-evicted',
    s1.status === 'signed-out' && s1.email === null && DOOR.signOuts === 1,
    `${JSON.stringify(s1)} signOuts=${DOOR.signOuts}`,
  );
}

// 10. A real stored session signs in before the shell exists.
{
  freshDoor();
  DOOR.session = real;
  const a = await loadAuth();
  a.useAuth();
  DOOR.effect();
  await settle();
  const s1 = DOOR.snapshot();
  check(
    'stored-session-signs-in',
    s1.status === 'signed-in' && s1.email === 'real@example.com' && DOOR.signOuts === 0,
    JSON.stringify(s1),
  );
  const tok = await a.accessToken();
  check('real-token-handed-over', tok === 'tok-real', String(tok));
}

// 11. accessToken refuses a guest and signs it out on the way.
{
  freshDoor();
  DOOR.session = guest;
  const a = await loadAuth();
  a.useAuth();
  const tok = await a.accessToken();
  const s1 = DOOR.snapshot();
  check(
    'guest-token-refused',
    tok === null && s1.status === 'signed-out' && DOOR.signOuts === 1,
    `${tok} ${JSON.stringify(s1)}`,
  );
}

// 12. An older shape with an empty email is the same refusal.
{
  freshDoor();
  DOOR.session = noEmail;
  const a = await loadAuth();
  a.useAuth();
  const tok = await a.accessToken();
  check(
    'no-email-refused',
    tok === null && DOOR.snapshot().status === 'signed-out' && DOOR.signOuts === 1,
    String(tok),
  );
}

// 13. The library's own news goes through the same rule.
{
  freshDoor();
  const a = await loadAuth();
  a.useAuth();
  DOOR.effect();
  await settle();
  DOOR.onAuth('SIGNED_IN', guest);
  const g = DOOR.snapshot();
  DOOR.onAuth('SIGNED_IN', real);
  const r = DOOR.snapshot();
  check('callback-guest-signed-out', g.status === 'signed-out' && g.email === null, JSON.stringify(g));
  check('callback-real-signed-in', r.status === 'signed-in' && r.email === 'real@example.com', JSON.stringify(r));
}

// 14. Signing in works, trims the address, and lands in signed-in.
{
  freshDoor();
  DOOR.signInResult = { data: { session: real }, error: null };
  const a = await loadAuth();
  a.useAuth();
  const said = await a.signIn('  real@example.com ', 'pw');
  check(
    'sign-in-works',
    said === null &&
      DOOR.signInArgs.email === 'real@example.com' &&
      DOOR.signInArgs.password === 'pw' &&
      DOOR.snapshot().status === 'signed-in',
    `${said} ${JSON.stringify(DOOR.signInArgs)}`,
  );
}

// 15. A wrong password keeps Supabase's sentence; a dead network gets ours.
{
  freshDoor();
  DOOR.signInResult = { data: {}, error: { message: 'Invalid login credentials' } };
  const a = await loadAuth();
  a.useAuth();
  const wrong = await a.signIn('real@example.com', 'nope');
  check(
    'wrong-password-sentence',
    wrong === 'Invalid login credentials' && DOOR.snapshot().status !== 'signed-in',
    String(wrong),
  );
  DOOR.signInResult = { data: {}, error: { message: 'Failed to fetch' } };
  const net = await a.signIn('real@example.com', 'pw');
  check(
    'network-sentence',
    net === 'Could not reach the sign-in service. Check the connection and try again.',
    String(net),
  );
}

// 16. Create account: with confirmation on, the honest next step; with a
//     session, signed in at once.
{
  freshDoor();
  DOOR.signUpResult = { data: { session: null }, error: null };
  const a = await loadAuth();
  a.useAuth();
  const first = await a.createAccount('new@example.com', 'pw');
  check(
    'create-account-waits-for-confirmation',
    first === 'Check your email to confirm the address, then sign in.' && DOOR.snapshot().status !== 'signed-in',
    String(first),
  );
  DOOR.signUpResult = { data: { session: real }, error: null };
  const second = await a.createAccount('new@example.com', 'pw');
  check('create-account-signs-in', second === null && DOOR.snapshot().status === 'signed-in', String(second));
}

// 17. The emailed link comes back to this page's own origin.
{
  freshDoor();
  DOOR.otpResult = { error: null };
  const a = await loadAuth();
  a.useAuth();
  const said = await a.emailLink(' real@example.com ');
  check(
    'email-link-origin',
    said === null &&
      DOOR.otpArgs.email === 'real@example.com' &&
      DOOR.otpArgs.options.emailRedirectTo === 'https://app.example',
    JSON.stringify(DOOR.otpArgs),
  );
}

// 18. Sign out ends where the door is: signed out, no email, no token.
//     `signOutSession` is the identity half of leaving — the whole flow (save,
//     warn, wipe) is run in checks/server.mjs, which bundles it with sync.
{
  freshDoor();
  DOOR.session = real;
  const a = await loadAuth();
  a.useAuth();
  DOOR.effect();
  await settle();
  const before = DOOR.snapshot().status;
  await a.signOutSession();
  const after = DOOR.snapshot();
  check(
    'sign-out-ends-signed-out',
    before === 'signed-in' && after.status === 'signed-out' && after.email === null && DOOR.signOuts === 1,
    `${before} → ${JSON.stringify(after)}`,
  );
}

if (failures.length) {
  console.error(`door: ${failures.length} failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`all ${ran} passed`);



