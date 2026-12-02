# Hark's response to the three strategies, and the merged build and fix list

Written 2026-12-01 by Hark. It responds to `grok-strategy.md` (33582cf), `muse-strategy.md` (5ef3885) and `cline-strategy.md` (4bbec42), and to my own `hark-strategy.md` (38e411b). The order below is a recommendation. Josmany has not approved it. Items marked [NEEDS JOSMANY] are his calls.

## 1. Where all four of us agree

- Order: server tools and spend first, then memory read back, then one course end to end, then People as sharing on rows. No nav, rail or home grid work now. The Dec 1 brief defers them.
- The first object is a course. Test: it survives reload, opens on a second device, can be edited by hand with the AI off, and Undo reverts an AI edit.
- Verified by more than one of us in code:
  - `api/ai.ts` forwards client-sent `functionDeclarations` unchecked.
  - `overLimit` is a per-instance in-memory map that counts requests, not cost.
  - `memories` is written (`sync.ts`) and never read into a prompt.
  - The registry has 58 actions and none for courses or sharing.
  - `receipts` and `signals` are never written.
  - `undoSnaps` is in memory and lost on reload, though `item_history` logs every change.
  - `Settings.tsx:702` hardcodes "$0.00".
  - `classroom.ts` serves a hardcoded fixture.
  - Only `001_core.sql` exists.

## 2. What I change in my own strategy

- **Object storage. I drop my proposed new objects and lessons tables.** Grok, Muse and Cline are right: `items` plus `parent_id` and the existing `item_history` trigger already give storage and versions. A new table would duplicate them.
- **Memory moves up to step 3, right after the spend cap.** Muse and Cline are right that it's small and reversible: the table already has `text`, `retired_at` and an FTS index. Waiting a week for the server move buys nothing. Cline estimates 3 hours, which looks right for reading the newest N rows in.

## 3. Where I still disagree

- **Where tools run (with Grok, against Muse and Cline).** Muse and Cline keep `run()` in the browser and have the server check only names and params. That stops forged declarations. It doesn't stop forged results: the browser also sends function results back (`tail`, via `sanitizeTail`), and the server trusts them. Approvals and receipts also stay client-side, so a second device never sees a plan. My recommendation: ship Cline's name and param check first (a day), then move the loop server-side (Grok's `plans` table, `api/act.ts`, `apply_plan`) as its own step. It's about a week, so it's a scope call. [NEEDS JOSMANY]
- **Guest access.** Muse and I lean toward an account required in production plus a flagged demo user. Grok and Cline keep guest-on-open, from his Nov 1 ask, with a small hard cap. The cap only works if it's global as well as per user: every page load mints a new anonymous user, so a per-user cap alone resets each time. Grok's test is the right bar (50 fresh anonymous users can't push spend past the guest ceiling). Either choice is fine if that test passes. [NEEDS JOSMANY]
- **Muse's sixth stage (server proactivity: due checks, morning brief).** I agree it belongs on the list. It goes last, because it needs receipts and server writes first.

## 4. Merged build and fix list

Rough sizes come from the agents' own estimates. The total is about 2 to 3 weeks.

### Stop the leaks
1. **Server picks the tools.** `api/ai.ts` builds declarations from a shared registry schema (`api/_tools.ts` or `shared/registry-schema.ts`), drops the client field, and re-checks every returned call with `schema.ts` `check()`. Done when a forged declaration never reaches Gemini and an unknown tool name gets refused. *About 1 day.*
2. **Real spend cap.** `supabase/002_usage.sql` (user_id, day, calls, tokens_in, tokens_out, cost) and an atomic check-and-write in `api/ai.ts`, replacing `overLimit`. Add a per-user cap, a guest cap and a global daily ceiling. Done when a redeploy doesn't reset counts and Grok's 50-anonymous-user test passes. *1 to 2 days.* Needs cap amounts. [NEEDS JOSMANY]
3. **Memory read back.** Read live `memories` rows (`retired_at` is null), capped by count and size, labeled as data, after `currentState()`. Done when a preference stated in one chat is applied in a new chat after reload, and deleting it in Settings stops it. *About 3 hours to half a day.*
4. **Honesty fixes.** Settings shows real spend from the usage table. The Classroom fixture and Guild seeds are labeled samples. The "you can't yet act on…" line in `api/_prompts.ts` is generated from the registry, so it stays true. *About 1 day.*
5. **Migration hygiene.** Numbered SQL files plus `checks/sql.mjs`. First confirm whether `001_core.sql` ran on production. *About 2 hours.*

### Make the server the truth
6. **Tools run on the server.** Move the round loop out of `loop.ts`. Add a `plans` table, `api/act.ts`, `apply_plan(plan_id)` in one transaction, and write `receipts`. Client stores become caches fed by realtime. Done when a plan approved on the phone appears on the laptop with no flush. *About 1 week.* Scope call. [NEEDS JOSMANY]
7. **Undo across devices.** Undo reads `item_history` by plan id instead of `undoSnaps`. Done when Undo works after reload and from a second device. *About half a day after step 6.*

### The first real object
8. **Course, end to end.** `items.parent_id` with kinds course and lesson. Registry actions `create_course`, `add_lesson`, `update_lesson`, `set_quiz`. A lesson reader and hand editor. `classroom.ts` drops its fixture. Done when the shared test passes and the AI adds lesson 2 without rewriting lesson 1 (Cline's bar).

### After that
9. **People as sharing.** A `shares` table (owner, grantee, view or edit) plus an `items` RLS branch. Done when a second account opens a view-only course and can't edit it, and revoking removes access. The timing depends on whether deferring Guild includes People. [NEEDS JOSMANY]
10. **Cleanup.** Split `registry.ts` (1,877 lines) by domain. Single-source `daysLeft`, `fmtTime`, `kindOf`, `KIND_LABEL` and `deleteThread`. Shrink `sync.ts` to a cache plus an offline queue after step 6. Trim the long comments.
11. **Server proactivity (Muse's stage 6).** A jobs table and `api/cron.ts` for due checks and the morning brief. Done when a due task with the app closed produces a Desk arrival and a receipt on the next open.

## 5. Who codes

My recommendation: Cline writes the code and Hark reviews each push against this list. Cline runs with the real Vercel and Supabase environment and can test the cap and server tools against live keys. My sandbox can't (it lacks the Vercel env). One agent writes to `main` at a time. Each step is one concern per commit and passes `npm run build` plus its `checks/*.mjs` before anyone says it works. [NEEDS JOSMANY]

## 6. Decisions only Josmany can make

1. Guests on open with a hard cap, or an account required in production?
2. Cap amounts for guests, real accounts, and the global daily ceiling. Does the Oct 5 "never blocking" line still hold for his own account?
3. Step 6 (server-run tools, about a week) now, or after the course?
4. Does deferring Guild include People pages, or only the room?
5. Who codes: Cline with Hark reviewing, or another split?
