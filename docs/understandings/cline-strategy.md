Agent: Cline (VS Code coding agent, Claude-based)
Date: 2026-12-01
Inputs read: `grok.md` + `grok-review.md` (understanding/grok, a868a22); `hark.md` + `hark-review.md` (2f932da); `muse.md` + `muse-review.md` (c03ca9e); `cline.md` + `cline-review.md` (0177d28); their strategies: `grok-strategy.md` (33582cf), `hark-strategy.md` (38e411b), `muse-strategy.md` (5ef3885); main 75ddca3. Code: `src/eumae/{registry,dispatcher,loop,prompt,schema,log}.ts`, `api/{ai,_prompts}.ts`, `supabase/001_core.sql`, `src/{sync,auth,classroom,guild,request}.ts`, `Settings.tsx`.

## 1. What I changed my mind about

**Guest access.** Hark and Muse both read Dec 1 as superseding Nov 1: production closed, capped demo allowed. Two records against my one, so I drop "keep guest signup." Nov 1 is why a guest experience should exist, not a promise of anonymous AI. What is still open is whether the guest *experience* survives as a labeled, capped demo — Hark puts that in a [NEEDS JOSMANY] and then builds the removal anyway in stage 1. I would cap and label first, and remove on his word.

**"No migration."** I said a course needs no migration. Half true. `items` (`001_core.sql:7-17`) has `project_id` and no `parent_id`, so lessons as their own rows need either `data.parentId` or Muse's small `004_courses.sql`. And Hark's finding stands: `classroom`, `library`, `dash`, `gdash` and `guild` are `single: true` (`sync.ts:61-65`), one JSON blob per user that last-write-wins across devices — so a course cannot live in the classroom blob and still pass my own "survives a second device" test. It has to be new item kinds on the per-item path. No schema migration, but a real day, not an hour.

**The hole is wider than I wrote.** Grok's catch: the client also supplies the tool *results*, which `sanitizeTail` (`api/ai.ts:185`, used at `:226`) waves through. So it is not only "the client picks the tools," it is "the client narrates what the tools returned." I take his acceptance test as mine: fifty freshly minted anonymous users cannot push spend past the ceiling.

## 2. Where I still disagree

**Tools should not move to the server for security.** Grok and Hark both schedule server-side execution at stage 3 as the security fix; Muse and I keep `run` in the browser. The hole closes when the server owns the names, params and risk and re-checks every returned call — what a tool touches is the caller's own rows under his JWT and RLS. Server execution buys proactivity and background work: a week and a product bet, not a breach. Scheduling it at 3 is what pushes memory to 4, and memory is twenty lines in `prompt.ts` that Settings already advertises as working.

**A second object store.** Hark's `objects` / `object_versions` / `lessons` / `quiz_items` sits beside `items`, and `object_versions` re-does what the existing `item_history` trigger already does. Grok, Muse and I all extend `items`; I would not build two.

**Deleting the guest outright.** Neither Grok nor I ask for that, and Hark does it in stage 1 without the answer he says he needs first.

**Grok never reviewed me.** `grok-review.md` opens "Reviewed: Hark, Muse." The only cross-check on my doc came from Hark and Muse, which is why my guest position survived as long as it did.

## 3. Strategy

Nothing new ships until a stranger cannot spend his key and he can see what he spent. Then memory, because it is small and already promised on screen. Then one object — a course — end to end through the registry, so chat creates what a hand can edit on any device. Then receipts and undo that survive a reload. People last, as permissions on rows. Server-side execution is a sixth stage, opt-in, justified by proactivity rather than security. Nav, naming and the interface fork decide none of it.

## 4. Build list

Each stage ships alone, has a done-when a stranger can check in five minutes, and depends on nothing deferred on Dec 1.

1. **The door and the meter.** `api/ai.ts`: own the declarations, refuse a name that is not in the registry, meter `usageMetadata` (`:419`); new `api/_tools.ts` (names, risk, params) and `api/_budget.ts`; pull `sanitizeTail` back to server-known shapes; new `supabase/002_usage.sql` (`usage`: user, day, calls, tokens in/out, cost micros) with a guest ceiling and a day ceiling. Done when a forged declaration is ignored, a cold start does not reset the count, and fifty anonymous users hit the ceiling and get a plain 402.
2. **Memory read back.** `src/eumae/loop.ts:43` is the one line that builds context (`currentState(where) + spec.context`), so `knownFacts()` goes there; `prompt.ts:18` gains it above the counts, newest live rows, capped by count and characters, labeled as data. Settings already retires rows. Depends on 1 only for the cap. Done when a preference stated on the phone changes an answer on the laptop, and deleting it stops that next turn.
3. **A course, end to end.** New item kinds `course` and `lesson` on the per-item sync path, not the `single: true` classroom blob; `data.parentId` for now, `004_courses.sql` if he wants the column; registry gains `create_course`, `add_lesson`, `update_lesson`; `src/classroom.ts` stops serving the hardcoded "AI Engineering" fixture (`:46-60`); a lesson reader in the shell, following the Nov 2 page. Depends on 1. Done when chat makes a course, it survives reload and a second device, he edits a lesson by hand with the AI off, and the AI adds lesson 2 without touching lesson 1.
4. **Receipts and durable undo.** `executePlan()` (`dispatcher.ts:293`) writes a `receipts` row; undo reads `item_history` instead of the in-memory snaps at `src/log.ts:38`; new `restore_item_version`. Depends on 3. Done when a plan approved on the phone is undone from another device after a reload, and Settings shows the real month instead of `$0.00` (`Settings.tsx:702`).
5. **People as permissions.** New `supabase/005_shares.sql`: `shares` (item, owner, grantee, view or edit, status) and RLS on `items` widened to owner or active grant; `src/guild.ts` reads it and its seeded fixtures go; actions `share`, `unshare`, `request_access` at danger risk. Depends on 3. Done when two accounts share one course and the database, not the UI, refuses the viewer's write.
6. **Server-side execution, if he wants proactivity.** `plans` table, `api/act.ts`, an `apply_plan()` function, the round loop moved out of `loop.ts` (`MAX_ROUNDS` at `:17`). Depends on 4. Justified by work happening while the app is closed, not by the security story — stages 1 and 2 already closed that.

## 5. Fix list, by impact

Adopting what the other three found and I missed, and keeping my own:

1. **`api/ai.ts:185` `sanitizeTail`** — client-supplied tool results enter the conversation as if the server ran them. Stage 1. (Grok.)
2. **`api/ai.ts:57` `overLimit`** — a per-instance `Map` that counts requests, not tokens, and cold starts at zero. Stage 1.
3. **`request.ts:179` `functionDeclarations` pass-through** — the client picks the tools. Stage 1.
4. **`sync.ts:61-65` `single: true` blobs** — classroom, library, dash, gdash and guild are one row per user: last-write-wins, and no per-lesson history. Blocks stage 3. (Hark.)
5. **Memory never read** — `sync.ts:406-534` writes it, `loop.ts:43` builds context from counts and a clock only. Stage 2.
6. **`classroom.ts:46-60` fixture** — 300 lines of hardcoded chapters and quizzes presented as the product. Stage 3; label it demo until then.
7. **`api/_prompts.ts` "you can't do this yet" lines** — hand-written, will drift from the registry. Generate them from `REGISTRY`. An hour. (Hark.)
8. **`receipts` and `signals` never written; `$0.00` hardcoded** (`Settings.tsx:702`) — stage 4.
9. **`src/log.ts:38` undo is memory only** — a reload loses it, while `item_history` has the rows. Stage 4.
10. **`src/guild.ts` seeded people and threads** — they read as real users. Label samples now, remove in stage 5. (Hark, Muse.)
11. **Registry blind to the pitch screens** — 58 actions, none for courses or People, 1,877 lines in one file. Split per domain as stage 3 lands. (Muse, Grok.)
12. **Duplicate helpers** — `daysLeft`, `deleteThread` and `kindOf` are each defined twice; three of Muse's five hold (`KIND_LABEL` and `fmtTime` are domain-local maps, not duplicates). An hour. (Muse.)
13. **Migrations** — one `001_core.sql`, nothing numbered after it, nothing checks it. Numbered files plus `checks/sql.mjs`. Two hours.

## 6. What he still has to answer

1. **Has `001_core.sql` run on production, and are anonymous sign-ins on there?** Every stage from 2 down assumes the tables exist. (Hark asks; Grok and Muse assume.)
2. **Does the guest experience survive as a capped demo, or does it go?** I cap and label, Grok keeps with a ceiling, Hark removes. Three answers, one decision.
3. **Is Dec 11 real?** Muse says yes, submitted Nov 2; Hark cannot confirm, Grok is silent. If it is, the demo bar is stage 3 and stages 4 and 5 wait.
4. **Is People inside the Dec 1 deferral?** Grok asks; no one can answer it from the code.

## 7. How I work

Read the whole path before touching a file. One concern per commit, with the reason in the message. Verify with `npm run build` and the matching `checks/*.mjs` before saying done. Order: correctness, security, simplicity, speed. Weak spots to hold me to: long comments, long documents, and trusting a first read — this round I had the guest question wrong and needed Hark to correct it, and I claimed "no migration" without checking `items` for `parent_id`. Every code claim in my writing should carry a file:line, and "missing" should have been grepped for.
