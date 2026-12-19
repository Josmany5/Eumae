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
 * bundled with esbuild — localStorage, IndexedDB and Supabase stubbed.
 *
 * Exit codes: 0 everything holds, 1 something does not.
 */
import { buildSync } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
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

if (failures.length) {
  console.error(`server: ${failures.length} failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`all ${ran} passed`);
