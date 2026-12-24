#!/usr/bin/env node
/* Usage check — the meter is real, every call writes its bill, and no dollar
 * figure ever reaches the browser.
 *
 * Added 2026-12-16 with the usage meter (supabase/002_usage.sql, api/_usage.ts,
 * api/usage.ts, src/usage.ts). The rules it holds, in the words they were asked
 * for:
 *   - every AI call that succeeds writes one row — so every `action === '…'`
 *     branch in api/ai.ts must call recordUsage, and a missing one is caught
 *     (the detector is itself run on a broken sample so it is known to catch);
 *   - every model the server can send to has a price, and no price is zero;
 *   - the price arithmetic is right: per-million tokens, cache hits charged once
 *     at the cached rate, $30/1M characters for speech, $30 vs $1.50 per 1M for
 *     image vs text tokens, and Best's price doubling on 2027-01-01;
 *   - the service key is the only reader of the table (row-level security on,
 *     no policies, anon/authenticated revoked) and the anon key is not used by
 *     the usage module;
 *   - the endpoint answers `{ usedPct, refillsAt }` and nothing else, and the
 *     client has no dollar sign in any code path that draws usage.
 *
 * The pure parts of api/_usage.ts are bundled with esbuild and executed, with
 * @supabase/supabase-js stubbed so no network is touched — the same way
 * checks/door.mjs runs src/auth.ts.
 *
 * Exit codes: 0 everything holds, 1 something does not.
 */
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const aiSrc = read('../api/ai.ts');
const usageSrc = read('../api/_usage.ts');
const endpointSrc = read('../api/usage.ts');
const clientSrc = read('../src/usage.ts');
const lineSrc = read('../src/components/shell/UsageLine.tsx');
const settingsSrc = read('../src/components/settings/Settings.tsx');
const sqlSrc = read('../supabase/002_usage.sql');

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
/* Comments stripped, so prose about what used to be there does not count as
   code that is still there. Crude on purpose, as in checks/door.mjs. */
const bare = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/* ── The source verdicts ─────────────────────────────────────────────────── */

/* Every `if (action === 'x')` branch in the file, as code from that test to the
   next one (or the end). */
function actionBranches(text) {
  const code = bare(text);
  const found = [];
  const re = /if \(action === '([A-Za-z]+)'\)/g;
  let m;
  while ((m = re.exec(code))) found.push({ action: m[1], at: m.index });
  return found.map((b, i) => ({
    action: b.action,
    body: code.slice(b.at, i + 1 < found.length ? found[i + 1].at : code.length),
  }));
}

/* Branches that never call recordUsage — the calls that would cost the owner
   money with no row to show for it. */
const unrecorded = (text) => actionBranches(text).filter((b) => !b.body.includes('recordUsage(')).map((b) => b.action);

{
  // 1. The in-memory cap is gone, replaced by the database allowance.
  const code = bare(aiSrc);
  const gone = ['overLimit', 'MAX_CALLERS', 'hits'].filter((n) => new RegExp(`\\b${n}\\b`).test(code));
  check('in-memory-cap-removed', gone.length === 0, gone.join(', '));
  check(
    'allowance-gate-is-month-spend',
    code.includes('monthSpend(callerId)') &&
      code.includes('spentUsd >= FREE_ALLOWANCE_USD') &&
      code.includes("code: 'usage_exhausted'") &&
      code.includes('res.status(429)'),
    '',
  );
  check('unreadable-usage-stops', code.includes("console.error('Usage check failed:'") && code.includes('res.status(503)'), '');
}

{
  // 2. Every action that answers records a row. The negative self-test below
  //    proves the detector notices a branch that forgot.
  const branches = actionBranches(aiSrc);
  const names = branches.map((b) => b.action);
  const expected = ['chat', 'chatStream', 'speak', 'generateImage'];
  check(
    'every-action-branch-found',
    expected.every((a) => names.includes(a)),
    names.join(', '),
  );
  const missing = unrecorded(aiSrc);
  check('no-action-skips-its-usage-row', missing.length === 0, missing.join(', '));
  const sample =
    "if (action === 'chat') { await recordUsage(id, {}); return res.status(200).json({}); }\n" +
    "if (action === 'speak') { return res.status(200).json({}); }\n";
  check('detector-catches-a-branch-without-a-row', JSON.stringify(unrecorded(sample)) === '["speak"]', JSON.stringify(unrecorded(sample)));
}

{
  // 3. The table is locked: RLS on, no policies, the public roles stripped, and
  //    the service key its only reader. No policy statement exists to widen it.
  check(
    'table-is-locked-shut',
    sqlSrc.includes('enable row level security') &&
      !/create\s+policy/i.test(sqlSrc) &&
      /revoke all on table public\.ai_usage from public, anon, authenticated;/i.test(sqlSrc) &&
      /grant all on table public\.ai_usage to service_role;/i.test(sqlSrc),
    '',
  );
  check(
    'table-has-searches-and-cost-check',
    sqlSrc.includes('searches') &&
      sqlSrc.includes('cost_usd      numeric(12, 6) not null default 0 check (cost_usd >= 0)') &&
      sqlSrc.includes('ai_usage_month_cost') &&
      sqlSrc.includes('ai_usage_search_count'),
    '',
  );
  const module = bare(usageSrc);
  check(
    'service-key-is-the-only-key-used',
    module.includes('SUPABASE_SERVICE_ROLE_KEY') && !module.includes('SUPABASE_ANON_KEY') && module.includes(".from('ai_usage')"),
    '',
  );
}

{
  // 4. The endpoint answers the meter and only the meter — no dollar figure, no
  //    allowance, nothing to multiply back into one.
  const code = bare(endpointSrc);
  check(
    'endpoint-is-signed-in-only',
    code.includes('verifyCaller') && code.includes('res.status(401)') && code.includes('meter(callerId)'),
    '',
  );
  check('endpoint-has-no-dollars', !/cost|usd|allowance/i.test(code) && !/\$/.test(code), '');
  check(
    'endpoint-says-when-it-cannot-read',
    code.includes('res.status(503)') && code.includes("'no-store'"),
    '',
  );
}

{
  // 5. The client draws a percentage and a refill date. No dollar sign in the
  //    meter module, the line under the composer, or the Usage pane.
  const clientCode = bare(clientSrc) + bare(lineSrc);
  check('client-meter-has-no-dollars', !/\$\s?\d/.test(clientCode) && !/cost_usd|costUsd/.test(clientCode), '');
  /* Anchored on `{view === 'usage'` — the pane branch — because `view === 'usage'`
     also appears in the effect that refreshes the meter when the pane opens. */
  const usagePane = bare(settingsSrc).split("{view === 'usage'")[1]?.split("view === '")[0] ?? '';
  check(
    'usage-pane-is-percentage-and-two-doors',
    usagePane.includes('usedPct') &&
      usagePane.includes('%') &&
      usagePane.includes('Add more usage') &&
      usagePane.includes('Upgrade membership') &&
      usagePane.includes('Refills') &&
      !/\$\s?\d/.test(usagePane),
    usagePane ? '' : 'usage pane not found',
  );
  check('usage-pane-says-warning-is-device-only', usagePane.includes('Saved on this device only'), '');
  const rail = bare(settingsSrc).includes("title: 'Usage', value: usage ? `${usage.usedPct}%`");
  check('rail-shows-a-percentage', rail, '');
}

/* ── The runnable part: api/_usage.ts, bundled with Supabase stubbed ─────── */

const stubs = {
  name: 'stubs',
  setup(b) {
    b.onResolve({ filter: /^@supabase\/supabase-js$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: `export function createClient() { throw new Error('no network in checks'); }`,
      loader: 'js',
    }));
  },
};

async function loadUsage() {
  const r = await build({
    entryPoints: [fileURLToPath(new URL('../api/_usage.ts', import.meta.url))],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
    plugins: [stubs],
  });
  const js = r.outputFiles[0].text;
  const mod = { exports: {} };
  new Function('module', 'exports', `${js}\nreturn module.exports;`)(mod, mod.exports);
  return mod.exports;
}

const U = await loadUsage();
const { callCost, meterView, monthStart, nextMonthStart, searchPoolStart, PRICES, FREE_ALLOWANCE_USD } = U;

const close = (a, b) => Math.abs(a - b) < 1e-9;
const dec = new Date('2026-12-16T12:00:00Z');
const jan = new Date('2027-01-01T00:00:00Z');


{
  // 6. Every model the server can send to has a price, and none is zero.
  const code = bare(aiSrc);
  const ids = new Set();
  for (const m of code.matchAll(/^\s*\w+:\s*'(gemini-[a-z0-9.-]+)'/gm)) ids.add(m[1]);
  for (const m of code.matchAll(/models\/(gemini-[a-z0-9.-]+):generateContent/g)) ids.add(m[1]);
  const unpriced = [...ids].filter((id) => {
    const rows = PRICES.models[id];
    return !rows || !rows.length || rows.some((r) => !(r.input > 0) || !(r.output > 0));
  });
  check(
    'every-model-has-a-price',
    ids.size >= 3 && unpriced.length === 0,
    unpriced.join(', ') || `ids: ${[...ids].join(', ')}`,
  );

  const speakModel = /const SPEAK_MODEL = '([^']+)'/.exec(code)?.[1];
  check(
    'speak-model-has-a-price',
    !!speakModel && (PRICES.speak[speakModel] || []).some((r) => r.perMillionChars > 0),
    String(speakModel),
  );
  check(
    'search-rules-are-priced',
    PRICES.search.length >= 2 && PRICES.search.every((s) => s.rule.free > 0 && s.rule.perThousand > 0),
    '',
  );
  check(
    'allowance-is-two-dollars-and-server-only',
    FREE_ALLOWANCE_USD === 2 && !bare(endpointSrc).includes('FREE_ALLOWANCE_USD'),
    String(FREE_ALLOWANCE_USD),
  );
}

{
  // 7. Pricing arithmetic. List prices read 2026-12-16 (api/_usage.ts).
  const cost = (m, at = dec, free = 0) => callCost(m, at, free);
  check('auto-input', close(cost({ model: 'gemini-2.5-flash-lite', inputTokens: 1_000_000 }), 0.1), String(cost({ model: 'gemini-2.5-flash-lite', inputTokens: 1_000_000 })));
  check('auto-output', close(cost({ model: 'gemini-2.5-flash-lite', outputTokens: 1_000_000 }), 0.4), '');
  // A cached prompt token is counted once, at the cached rate — never twice.
  check(
    'cached-is-charged-once',
    close(cost({ model: 'gemini-2.5-flash-lite', inputTokens: 1_000_000, cachedTokens: 1_000_000 }), 0.01),
    String(cost({ model: 'gemini-2.5-flash-lite', inputTokens: 1_000_000, cachedTokens: 1_000_000 })),
  );
  check('fast-input', close(cost({ model: 'gemini-3.5-flash-lite', inputTokens: 1_000_000 }), 0.3), '');
  check('fast-output', close(cost({ model: 'gemini-3.5-flash-lite', outputTokens: 1_000_000 }), 2.5), '');

  // Best doubles on 2027-01-01, and the call's own day decides.
  check('best-in-2026', close(cost({ model: 'gemini-3.8-flash', inputTokens: 1_000_000 }), 0.75), '');
  check('best-out-2026', close(cost({ model: 'gemini-3.8-flash', outputTokens: 1_000_000 }), 3.75), '');
  check('best-in-2027', close(cost({ model: 'gemini-3.8-flash', inputTokens: 1_000_000 }, jan), 1.5), '');
  check('best-out-2027', close(cost({ model: 'gemini-3.8-flash', outputTokens: 1_000_000 }, jan), 7.5), '');
  check(
    'best-cached-2027',
    close(cost({ model: 'gemini-3.8-flash', inputTokens: 1_000_000, cachedTokens: 1_000_000 }, jan), 0.15),
    '',
  );
  check(
    'best-dec-31-still-2026',
    close(cost({ model: 'gemini-3.8-flash', inputTokens: 1_000_000 }, new Date('2026-12-31T23:59:59Z')), 0.75),
    '',
  );

  // Images: $0.25 in, $30 image tokens, $1.50 text tokens.
  check('image-input', close(cost({ model: 'gemini-3.1-flash-lite-image', inputTokens: 1_000_000 }), 0.25), '');
  check(
    'image-output-at-image-rate',
    close(cost({ model: 'gemini-3.1-flash-lite-image', outputTokens: 1_000_000, imageTokens: 1_000_000 }), 30),
    '',
  );
  check(
    'image-text-output-at-text-rate',
    close(cost({ model: 'gemini-3.1-flash-lite-image', outputTokens: 1_000_000 }), 1.5),
    '',
  );
  check(
    'image-mixed-output',
    close(cost({ model: 'gemini-3.1-flash-lite-image', outputTokens: 1_000_000, imageTokens: 500_000 }), 15.75),
    '',
  );

  // Speech: $30 per 1M characters, not per token, and no token rate needed.
  check('speak-per-character', close(cost({ model: 'chirp3-hd', audioChars: 1_000_000 }), 30), '');
  check('speak-a-sentence', close(cost({ model: 'chirp3-hd', audioChars: 200 }), 0.006), '');

  // Searches: free inside the pool, then $14/1,000 on 3.x and $35/1,000 on 2.5.
  check('search-in-free-pool-is-free', cost({ model: 'gemini-3.8-flash', searches: 1 }, dec, 1) === 0, '');
  check('search-past-pool-3x', close(cost({ model: 'gemini-3.8-flash', searches: 1 }), 0.014), '');
  check('search-past-pool-2-5', close(cost({ model: 'gemini-2.5-flash-lite', searches: 1 }), 0.035), '');
  check('search-thousand-3x', close(cost({ model: 'gemini-3.8-flash', searches: 1000 }), 14), '');

  // Everything together, added once.
  check(
    'a-whole-grounded-turn',
    close(
      cost({ model: 'gemini-3.8-flash', inputTokens: 2_000_000, cachedTokens: 1_000_000, outputTokens: 100_000, searches: 1 }),
      0.75 + 0.075 + 0.375 + 0.014,
    ),
    '',
  );

  // A model with no price is loud, never free.
  let threw = false;
  try {
    cost({ model: 'gemini-9-nope', inputTokens: 1 });
  } catch {
    threw = true;
  }
  check('unpriced-model-throws', threw, '');
}


{
  // 8. The meter's answer is two fields, the month turns over at UTC midnight on
  //    the first, and the search pool starts where Google's does.
  const m = meterView(1, dec);
  check('meter-half', m.usedPct === 50 && m.refillsAt === '2027-01-01T00:00:00.000Z', JSON.stringify(m));
  check('meter-two-fields-only', Object.keys(m).join(',') === 'usedPct,refillsAt', Object.keys(m).join(','));
  check('meter-zero', meterView(0, dec).usedPct === 0, '');
  check(
    'meter-clamps-at-100',
    meterView(5, dec).usedPct === 100 && meterView(FREE_ALLOWANCE_USD, dec).usedPct === 100,
    '',
  );
  check(
    'month-boundaries',
    monthStart(dec).toISOString() === '2026-12-01T00:00:00.000Z' &&
      nextMonthStart(new Date('2026-12-31T23:59:59Z')).toISOString() === '2027-01-01T00:00:00.000Z',
    `${monthStart(dec).toISOString()} / ${nextMonthStart(dec).toISOString()}`,
  );
  check(
    'search-pools',
    searchPoolStart('gemini-3.8-flash', dec)?.toISOString() === '2026-12-01T00:00:00.000Z' &&
      searchPoolStart('gemini-2.5-flash-lite', dec)?.toISOString() === '2026-12-16T00:00:00.000Z' &&
      searchPoolStart('chirp3-hd', dec) === null,
    '',
  );
}

if (failures.length) {
  console.error(`\n${failures.length} of ${ran} usage checks failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`\nall ${ran} usage checks passed`);

