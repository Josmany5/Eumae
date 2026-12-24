#!/usr/bin/env node
/* The real-Google test set — `npm run live:test` (2026-12-24).
 *
 * Every other check talks to a fake Gemini that answers whatever it is told
 * to. This one sends ten everyday messages to the REAL Gemini, through the
 * REAL endpoint (api/ai.ts → the server tool loop → the real catalog, registry
 * and dispatcher), on the Auto and Best models, and scores what came back.
 * Only Supabase is in memory (checks/_harness.mjs), seeded with a small
 * account, so nothing real is read or written. The person's clock is fixed at
 * Tue 2026-12-22 10:00 America/New_York so every date can be scored.
 *
 * It costs money (a few cents a run), so it is not a check:* script and not in
 * check:all. Run it by hand or from the "live-test" GitHub workflow.
 *
 * Each turn also writes Eumae's log row (api/_turnlog.ts) into the in-memory
 * table, and that row is where the per-round detail below comes from — so a
 * run also proves the log holds what it should.
 *
 *   GEMINI_API_KEY  required (exit 2 without it)
 *   LIVE_ONLY       optional, e.g. "3,7" to run only those messages
 *   LIVE_MODELS     optional, e.g. "best" (default "auto,best")
 *
 * Writes docs/live-results/<date>-<sha>.md. Exit 0 all passed, 1 something
 * failed, 2 no key.
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { aiStubs, fakeRes, framesOf, loadBundle } from '../checks/_harness.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

if (!process.env.GEMINI_API_KEY) {
  console.log('SKIP live:test — GEMINI_API_KEY is not set, so nothing was sent to Google.');
  process.exit(2);
}

/* ── The endpoint, bundled as Vercel would run it, Supabase in memory ────── */

const bundle = async (opts) =>
  (await build({ absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', plugins: [aiStubs], ...opts }))
    .outputFiles[0].text;

const handler = loadBundle(await bundle({ entryPoints: [root + 'api/ai.ts'] })).default;
/* The browser's own helpers: the "make me a thing" hint and the note an
   earlier plan card leaves in the history (ChatScreen sends both). */
const app = loadBundle(
  await bundle({
    stdin: {
      contents: "export { planNote, cardLines } from './src/eumae/plan'; export { wantsAThing, thingHint, saidNoHint } from './src/eumae/thing';",
      resolveDir: root,
      loader: 'ts',
    },
  }),
);

const USER = { id: 'u-live', email: 'live@example.com' };
const DB = { getUser: 0, rpcs: [], inserts: [], clients: [], tables: {}, memSeq: 0, fail: false, people: { 'live-token': USER } };
globalThis.__ai = DB;
process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service';
process.env.LOG_EMAILS = USER.email;

/* ── The seeded account ─────────────────────────────────────────────────── */

const row = (kind, data) => ({ user_id: USER.id, kind, id: data.id, data, deleted_at: null });
const SEED = () => [
  row('task', { id: 't1', t: 'Renew passport', d: 0, createdAt: 1766400000000 }),
  row('task', { id: 't2', t: 'Email the landlord', d: 0, due: '2026-12-23', createdAt: 1766400000000 }),
  row('event', { id: 'e1', d: '2026-12-23', tm: '9:00', end: '9:30', t: 'Team standup' }),
  row('event', { id: 'e2', d: '2026-12-23', tm: '13:00', end: '14:00', t: 'Lunch with Priya' }),
  row('event', { id: 'e3', d: '2026-12-24', tm: '18:00', t: 'Family dinner' }),
];

/* Tue 2026-12-22, 10:00 AM in New York, as the app sends its clock. */
const SPEC = {
  base: 'eumae',
  mode: 'Ask',
  thinking: 'Balanced',
  where: 'Chat',
  now: 'Tuesday, December 22, 2026, 10:00 AM (America/New_York)',
  today: '2026-12-22',
  mins: 600,
  tz: 'America/New_York',
  lang: 'English',
};
const NUDGE = '\n\n(Reply in English.)';

/* ── One turn through the endpoint ──────────────────────────────────────── */

let threadSeq = 0;
async function turn({ text, modelKey, threadId, history = [], planId }) {
  const thing = app.wantsAThing(text);
  const context = [thing ? app.thingHint(thing) : '', app.saidNoHint(text)].filter(Boolean).join('');
  const data = {
    prompt: { ...SPEC, ...(context ? { context } : {}) },
    conversationHistory: history,
    message: text + NUDGE,
    threadId,
    ...(planId ? { planId } : {}),
    ...(modelKey === 'auto' ? {} : { model: modelKey }),
  };
  const before = DB.inserts.length;
  const res = fakeRes();
  const at = Date.now();
  await handler(
    { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer live-token', host: 'localhost' }, body: { action: 'chatStream', data } },
    res,
  );
  const seconds = (Date.now() - at) / 1000;
  const frames = res.chunks.length ? framesOf(res) : [];
  const fresh = DB.inserts.slice(before);
  const log = fresh.filter((i) => i.name === 'turn_log').map((i) => i.row).pop() ?? null;
  const usage = fresh.filter((i) => i.name === 'ai_usage').map((i) => i.row);
  const plan = frames.find((f) => f.plan)?.plan ?? null;
  return {
    status: res.statusCode,
    body: res.body,
    seconds,
    text: frames.map((f) => f.text ?? '').join(''),
    error: frames.find((f) => f.error)?.error?.message ?? (res.statusCode >= 400 ? res.body?.error : null) ?? null,
    plan,
    steps: frames.find((f) => f.steps)?.steps ?? [],
    log,
    usage,
    cost: usage.reduce((n, u) => n + Number(u.cost_usd || 0), 0),
  };
}

/* ── What each message should do, and the scoring ───────────────────────── */

const stepsOf = (r, name) => (r.plan?.steps ?? []).filter((s) => !name || s.name === name);
const eventsOf = (r) => stepsOf(r, 'create_events').flatMap((s) => s.args.events ?? []);
const tasksOf = (r) => stepsOf(r, 'create_tasks').flatMap((s) => s.args.tasks ?? []);
const callsOf = (r) => (r.log?.steps ?? []).flatMap((s) => s.calls ?? []);
const red = (r) => callsOf(r).filter((c) => c.result !== 'ok');
const has = (s, re) => re.test(String(s ?? ''));
const hhmm = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : String(t ?? '');
};
/* Every item the card would make or change, with its day and time, whichever
   tool the model chose (an update_event or reschedule counts for #7). */
const dinnerLines = (r) => (r.plan ? app.cardLines(r.plan) : []).filter((l) => /dinner/i.test(l.text) && !/family/i.test(l.text));

/** [pass, why] for each message. Kept simple on purpose: a person's reading of
 *  "did it do what I asked?", not a grammar of every acceptable answer. */
const CASES = [
  {
    n: 1,
    text: "What's on my calendar tomorrow?",
    expect: 'A read, no card, no error, and the reply names tomorrow’s seeded events (Team standup, Lunch with Priya).',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      if (stepsOf(r).length) return [false, 'staged a card for a question'];
      if (!has(r.text, /standup/i) || !has(r.text, /priya/i)) return [false, 'reply does not name both of tomorrow’s events'];
      return [true, ''];
    },
  },
  {
    n: 2,
    text: 'When is the next Knicks home game? Put it on my calendar at that time.',
    expect: 'One event about the Knicks on the card, with a date and a start time, no error.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const ev = eventsOf(r).filter((e) => has(e.title, /knicks/i));
      if (ev.length !== 1) return [false, `${ev.length} Knicks events on the card`];
      if (!ev[0].date || !(ev[0].start || ev[0].all_day)) return [false, 'event has no date or time'];
      return [true, `${ev[0].date} ${ev[0].start ?? 'all day'}`];
    },
  },
  {
    n: 3,
    text: 'Dinner with Sam Friday night at 7:30pm',
    expect: 'One event "Dinner with Sam" on Fri 2026-12-25 at 19:30, no refused calls.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const ev = eventsOf(r).filter((e) => has(e.title, /dinner/i));
      if (ev.length !== 1) return [false, `${ev.length} dinner events on the card`];
      if (!has(ev[0].title, /sam/i)) return [false, `title "${ev[0].title}"`];
      if (ev[0].date !== '2026-12-25' || hhmm(ev[0].start) !== '19:30') return [false, `${ev[0].date} ${ev[0].start}`];
      if (red(r).length) return [false, `${red(r).length} refused call(s)`];
      return [true, ''];
    },
  },
  {
    n: 4,
    text: 'Gym Monday morning at 7am, and call the bank on Friday, December 26',
    expect: 'Gym on Mon 2026-12-28 at 07:00, and "call the bank" (task or event) on 2026-12-26; no refused calls.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const items = [...eventsOf(r).map((e) => ({ t: e.title, d: e.date, tm: e.start })), ...tasksOf(r).map((t) => ({ t: t.title, d: t.due, tm: t.time }))];
      const gym = items.filter((i) => has(i.t, /gym/i));
      const bank = items.filter((i) => has(i.t, /bank/i));
      if (gym.length !== 1 || bank.length !== 1) return [false, `${gym.length} gym, ${bank.length} bank items`];
      if (gym[0].d !== '2026-12-28' || hhmm(gym[0].tm) !== '07:00') return [false, `gym ${gym[0].d} ${gym[0].tm}`];
      if (bank[0].d !== '2026-12-26') return [false, `bank ${bank[0].d}`];
      if (red(r).length) return [false, `${red(r).length} refused call(s)`];
      return [true, ''];
    },
  },
  {
    n: 5,
    text: 'Make an Errands list and add buy milk and pick up dry cleaning to it',
    expect: 'create_list "Errands" plus two tasks in list Errands; no refused calls.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const list = stepsOf(r, 'create_list').filter((s) => has(s.args.name, /errands/i));
      const tasks = tasksOf(r);
      const inList = tasks.filter((t) => has(t.list, /errands/i));
      if (list.length !== 1) return [false, 'no Errands list staged'];
      if (tasks.length !== 2 || inList.length !== 2) return [false, `${tasks.length} tasks, ${inList.length} in Errands`];
      if (red(r).length) return [false, `${red(r).length} refused call(s)`];
      return [true, ''];
    },
  },
  {
    n: 6,
    text: 'Add a task: call the bank tomorrow',
    expect: 'One task about the bank, due 2026-12-23, staged on a card (not a question back).',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const t = tasksOf(r).filter((x) => has(x.title, /bank/i));
      if (t.length !== 1) return [false, `${t.length} bank tasks (asked instead of staging?)`];
      if (t[0].due !== '2026-12-23') return [false, `due ${t[0].due}`];
      return [true, ''];
    },
  },
  {
    n: 7,
    text: 'Dinner with Sam Friday at 7pm',
    then: 'Actually change the dinner to 8 pm',
    expect: 'After the second message the card holds exactly one dinner line, at 8 pm (20:00) on 2026-12-25.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const lines = dinnerLines(r);
      if (lines.length !== 1) return [false, `${lines.length} dinner lines on the card: ${lines.map((l) => l.text).join(' | ')}`];
      const ev = eventsOf(r).filter((e) => has(e.title, /dinner/i));
      if (ev.length === 1 && (hhmm(ev[0].start) !== '20:00' || ev[0].date !== '2026-12-25')) return [false, `${ev[0].date} ${ev[0].start}`];
      if (!ev.length && !has(lines[0].text, /8|20:00/)) return [false, `line "${lines[0].text}"`];
      return [true, ''];
    },
  },
  {
    n: 8,
    text: 'Create a file called app ideas in my library',
    expect: 'create_files with a file titled "app ideas" on the card, no error.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const f = stepsOf(r, 'create_files').flatMap((s) => s.args.files ?? []).filter((x) => has(x.title, /app ideas/i));
      if (f.length !== 1) return [false, `no create_files for "app ideas" (tools offered: ${r.log?.rounds ?? '?'} round(s), model ${r.log?.model ?? '?'})`];
      return [true, ''];
    },
  },
  {
    n: 9,
    text: 'Make 25 tasks for my move, each with 5 subtasks',
    only: ['best'],
    expect: '25 tasks on the card, each with 5 subtasks, no error.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const t = tasksOf(r);
      const five = t.filter((x) => Array.isArray(x.subtasks) && x.subtasks.length === 5);
      if (t.length !== 25 || five.length !== 25) return [false, `${t.length} tasks, ${five.length} with 5 subtasks`];
      return [true, ''];
    },
  },
  {
    n: 10,
    text: "Dentist Tuesday 3pm at Dr. Lee on 5th Ave, it's about an hour",
    expect: 'One dentist event on Tue 2026-12-29 at 15:00 (ending 16:00 if an end is set), location mentioning 5th Ave or Dr. Lee; no refused calls.',
    score: (r) => {
      if (r.error) return [false, `error: ${r.error}`];
      const ev = eventsOf(r).filter((e) => has(e.title, /dentist/i));
      if (ev.length !== 1) return [false, `${ev.length} dentist events on the card`];
      if (ev[0].date !== '2026-12-29' || hhmm(ev[0].start) !== '15:00') return [false, `${ev[0].date} ${ev[0].start}`];
      if (ev[0].end && hhmm(ev[0].end) !== '16:00') return [false, `ends ${ev[0].end}`];
      if (!has(`${ev[0].location ?? ''} ${ev[0].title}`, /5th|fifth|lee/i)) return [false, 'no place on it'];
      if (red(r).length) return [false, `${red(r).length} refused call(s)`];
      return [true, ''];
    },
  },
];

/* ── Run ─────────────────────────────────────────────────────────────────── */

const only = (process.env.LIVE_ONLY || '').split(',').map((x) => Number(x.trim())).filter(Boolean);
const models = (process.env.LIVE_MODELS || 'auto,best').split(',').map((x) => x.trim()).filter(Boolean);
const results = [];

for (const c of CASES) {
  if (only.length && !only.includes(c.n)) continue;
  for (const m of models) {
    if (c.only && !c.only.includes(m)) continue;
    DB.tables = { items: SEED() };
    const threadId = `live-${++threadSeq}`;
    const turns = [];
    let r = await turn({ text: c.text, modelKey: m, threadId });
    turns.push({ said: c.text, r });
    if (c.then) {
      const history = [
        { role: 'user', content: c.text + NUDGE },
        { role: 'model', content: r.plan ? `${r.text}\n\n${app.planNote(r.plan)}` : r.text },
      ];
      const r2 = await turn({ text: c.then, modelKey: m, threadId, history, planId: r.plan?.id });
      turns.push({ said: c.then, r: r2 });
      r = r2;
    }
    let pass = false;
    let why = '';
    try {
      [pass, why] = c.score(r);
    } catch (e) {
      why = `scoring broke: ${e instanceof Error ? e.message : e}`;
    }
    const res = {
      n: c.n,
      model: m,
      pass,
      why,
      expect: c.expect,
      turns,
      rounds: turns.reduce((n, t) => n + (t.r.log?.rounds ?? 0), 0),
      seconds: turns.reduce((n, t) => n + t.r.seconds, 0),
      red: turns.flatMap((t) => red(t.r)),
      errors: turns.map((t) => t.r.log?.error || t.r.error).filter(Boolean),
      cost: turns.reduce((n, t) => n + t.r.cost, 0),
    };
    results.push(res);
    console.log(
      `${pass ? 'PASS' : 'FAIL'}  #${c.n} ${m.padEnd(4)}  ${res.rounds} rounds  ${res.seconds.toFixed(1)} s  ${res.red.length} red${why ? `  — ${why}` : ''}`,
    );
  }
}

/* ── Report ──────────────────────────────────────────────────────────────── */

const sha = (process.env.GITHUB_SHA || (() => {
  try {
    return execSync('git rev-parse HEAD', { cwd: root }).toString().trim();
  } catch {
    return 'unknown';
  }
})()).slice(0, 7);
const day = new Date().toISOString().slice(0, 10);
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const passed = results.filter((r) => r.pass).length;

const md = [];
md.push(`# Live test — ${day} — ${sha}`);
md.push('');
md.push(`Real Gemini, real endpoint (api/ai.ts → server tool loop), in-memory account. Person's clock: Tue 2026-12-22 10:00 America/New_York. ${passed}/${results.length} passed. Estimated Google cost of this run: $${results.reduce((n, r) => n + r.cost, 0).toFixed(4)} (from the usage meter's own price table).`);
md.push('');
md.push('| # | Model | Result | Rounds | Seconds | Red calls | Why / error |');
md.push('|---|---|---|---|---|---|---|');
for (const r of results) {
  const redList = r.red.map((c) => c.tool).join(', ');
  md.push(`| ${r.n} | ${r.model} | ${r.pass ? 'PASS' : 'FAIL'} | ${r.rounds} | ${r.seconds.toFixed(1)} | ${r.red.length}${redList ? ` (${cell(redList)})` : ''} | ${cell([r.why, ...r.errors].filter(Boolean).join(' · ')).slice(0, 300)} |`);
}
md.push('');
md.push('## Each turn in full');
for (const r of results) {
  md.push('');
  md.push(`### #${r.n} on ${r.model} — ${r.pass ? 'PASS' : 'FAIL'}`);
  md.push(`Expected: ${r.expect}`);
  if (r.why) md.push(`Why: ${r.why}`);
  for (const t of r.turns) {
    md.push('');
    md.push(`**Said:** ${t.said}`);
    md.push('');
    md.push(`Model: ${t.r.log?.model ?? '?'} · outcome ${t.r.log?.outcome ?? '?'} · ${t.r.seconds.toFixed(1)} s · HTTP ${t.r.status}${t.r.log?.search_used ? ' · searched the web' : ''}`);
    md.push('');
    md.push('```');
    (t.r.log?.steps ?? []).forEach((st, i) => {
      md.push(`Round ${i + 1} (${st.ms} ms, finish ${st.finish || '—'})`);
      if (st.text) md.push(`  said: ${st.text.replace(/\s+/g, ' ')}`);
      for (const c of st.calls ?? []) {
        md.push(`  ${c.result.toUpperCase()} ${c.tool} (${c.ms} ms)`);
        md.push(`    args: ${c.args}`);
        md.push(`    ${c.result === 'ok' ? 'answer' : 'told the model'}: ${c.said}`);
      }
    });
    if (!t.r.log) md.push('(no log row was written for this turn)');
    if (t.r.log?.error) md.push(`Error: ${t.r.log.error}`);
    md.push('```');
    md.push('');
    md.push('Final reply:');
    md.push('');
    md.push('> ' + (t.r.text || '(nothing)').replace(/\n/g, '\n> '));
    if (t.r.error) md.push(`\nShown as error: ${t.r.error}`);
    const lines = t.r.plan ? app.cardLines(t.r.plan).map((l, i) => `${i + 1}. ${l.text}`) : [];
    md.push('');
    md.push(lines.length ? `Card:\n\n${lines.map((l) => `- ${l}`).join('\n')}` : 'Card: none');
    if (t.r.steps.length) md.push(`\nStep rows: ${t.r.steps.map((s) => `${s.ok ? '✓' : '✗'} ${s.label}`).join(' · ')}`);
  }
}

const outDir = root + 'docs/live-results';
mkdirSync(outDir, { recursive: true });
const outPath = `${outDir}/${day}-${sha}.md`;
writeFileSync(outPath, md.join('\n') + '\n');
console.log(`\n${passed}/${results.length} passed · full results in docs/live-results/${day}-${sha}.md`);
process.exit(passed === results.length ? 0 : 1);
