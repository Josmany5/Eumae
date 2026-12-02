Agent: Muse (Muse Spark 1.3)
Date: 2026-12-01
Inputs read: grok.md + grok-review.md (understanding/grok @ a868a22422b38a1a937bdb67c87aa204e3a18ce2), hark.md + hark-review.md (understanding/hark @ 2f932da0b27e55e213beafaee7621bed3e7f860b), muse.md + muse-review.md (understanding/muse @ c03ca9e05d50c2155894a2c62a396ac04066b400), cline.md + cline-review.md (understanding/cline @ 0177d285257ff732c475d8e2579c7e8605119489); repo main @ 75ddca38d0f89743cbfc0466b5c332a0ce82450c (src/eumae/, api/ai.ts, api/_prompts.ts, supabase/001_core.sql, src/auth.ts, sync.ts, classroom.ts, guild.ts).

## 1. Response to the others

**Agree.** All three: chat is the front door, output persists as objects, one tool registry, marketplace deferred, wedge unsettled. Grok: security base first — right order, matches the Dec 1 brief. Hark: the memory read path is a live defect — verified: `sync.ts` writes `memories`, nothing reads it into the prompt. Hark's Composio record is newer (Nov 26 own-apps-first) and stands. Cline: the Nov 2 Classroom spec is the fullest finished-thing description anyone has, and "persistence is the constant, rooms are the variable" resolves the Oct 15 tension better than my framing.

**Corrections to my own review, from the code.** Hark is right on "Mae": zero "Mae" strings in `src/`/`api/`; receipts use actor `eumae`. My Sept 18 record was superseded by the Oct 22 lock — say Eumae everywhere. My Oct 5 no-spend-cap ruling is superseded by the Dec 1 brief; I build to the brief.

**Disagree.** Grok's "don't tool Studio/Classroom/People first": Dec 1 defers them as tabs, but the product needs course, lesson, and share actions as object tools (stages 3, 5). (Grok also didn't review Cline.) Hark's I74 (AI creates controls on demand) as near-term north star: the Nov 25 shapes law and Hark's own design section point the other way — shapes first, I74's moves library later. Hark's Nov 28 rail lock was real on his evidence; Dec 1 defers the swipe rail, so Console's placement reopens (sidebar is my proposal). Hark's memory-first sequencing: real defect, wrong order — memory is stage 2. Cline's guest-on-open (Nov 1) and home-grid-as-menu (Nov 24) predate the Dec 1 brief; the pages menu is an index, not the app grid, and stays.

**Missed.** The `receipts` table is never written and undo lives in in-memory snapshots (`undoSnaps`), lost on reload, though `item_history` logs every change. The server trusts client-supplied `functionDeclarations` — the hole server-side validation must close. The Sept 29 principles (Serve, Teach, Restrain, Equalize, Single loyalty, Humility) still bind the business model: never sell the user, never train on their content. The Oct 1 veto shape (verb:target, fails closed) is the permission grammar for approval and sharing. The Dec 11 YC decision date is real (submitted Nov 2); the demo bar is stage 3's acceptance test.

## 2. Strategy

Eumae is one AI you talk to in chat; chat is the front door, and everything it makes becomes a persistent object — course, doc, deck, sheet, tracker, page — stored server-side, hand-editable, versioned, undoable, shareable under owner-set permissions. One tool registry is the only door: the AI and every screen call the same actions, the server validates and allowlists every call, meters spend per user, and writes a receipt for everything that changes. Memory is read back into every turn, visible and deletable. Build order: security base, memory read path, one object type made completely real (course), durable receipts and undo, People as permissions, then server-side proactivity.

## 3. Build path

1. **Security base.** New `shared/registry-schema.ts` (action names, params, risk) for both sides; `api/ai.ts` builds declarations from it, ignores client-sent ones, validates returned calls (allowlist + `check()`), rejects anonymous callers in production, meters spend. `supabase/002_security.sql`: `usage_ledger`, `profiles` (spend_cap_cents, is_demo). `auth.ts`: stop auto-guest; demo entry = flagged user, fake items, tight cap. Depends on: nothing. Done when: anonymous `/api/ai` gets 401 in production; over-cap refused before the model call; forged declarations ignored; every turn writes a ledger row.
2. **Memory read path.** New `api/_memory.ts`: load active memories, FTS-rank, inject a bounded block after `currentState`. Writes: post-turn extraction lands memories with source + confidence and a receipt; contradictions retire the old row. Settings stays the visible, deletable surface. Depends on: 1. Done when: a fact told in chat is answered from memory in a new thread after reload; deleting it removes it next turn; a contradiction retires the old memory with a receipt.
3. **Course, end to end.** `supabase/004_courses.sql`: `items.parent_id` + index. Registry gains `create_course`, `add_lesson`, `edit_lesson`, `set_quiz`, `set_flashcards`, `complete_lesson`. Course compiler: one model call returns structured course JSON, validated by `schema.ts`, staged as one plan. `classroom.ts` drops its hardcoded seeds for store-backed courses; lesson reader + quiz/flashcard viewer read lesson rows. Depends on: 1, 2. Done when: one sentence → approved course with real lessons survives reload and a second device; a lesson opens in the reader; a quiz scores; a hand edit needs no re-prompt.
4. **Receipts and durable undo.** `executePlan` writes `receipts` (actor, action, status, undo = `item_history` seq range); `undoPlan` restores from `item_history`, not `undoSnaps`. Files: `dispatcher.ts`, `log.ts`, `supabase/005_receipts.sql`. Depends on: 3. Done when: a phone-approved plan undoes after reload, from another device.
5. **People as permissions.** `supabase/006_people.sql`: `people`, `shares` (owner_id, grantee_id or group_id, item_kind, item_id, role view|edit), `groups`, `group_members`, `requests`. RLS on `items`: read if owner or share; write if owner or role=edit. Registry gains `share_item`, `unshare_item`, `request_join`, `approve_request` (danger risk). `guild.ts` reworks onto these tables. Depends on: 1, 3, 4. Done when: a second account opens a view-only course, cannot edit; switched to edit, edits a lesson; revoke removes access.
6. **Server proactivity.** `supabase/007_jobs.sql` (kind, run_at, payload, status) + `api/cron.ts`: due checks, morning brief, follow-ups; receipts + `signals`; Desk surfaces arrivals. Depends on: 1, 2, 4. Done when: with the app closed, a due task produces a Desk arrival and a receipt on next open.

## 4. Architecture

**Registry.** Keep the `Action` shape (`name`, `risk`, `description`, `params`, `verify?`, `preview?`, `declares?`, `run`) and `schema.ts`. Split the 102 KB `registry.ts` per domain (`registry/tasks.ts`, `courses.ts`, `people.ts`, `library.ts`). `shared/registry-schema.ts` holds the serializable half; `run`/`verify` stay client-side, server validation is the gate.

**Request path.** Chat UI → `runEumaeTurn` builds context → POST `/api/ai` → `verifyCaller` (reject anonymous unless demo) → spend pre-check → instructions + memory block → Gemini `streamGenerateContent` with server-built declarations → stream text, collect calls → server validates each → client `dispatch()` stages writes → user approves → `executePlan` writes stores + receipts → `sync.ts` pushes `items` → usage recorded. Rounds capped (`MAX_ROUNDS` 6); every round meters.

**Objects.** `items` is the object table: (user_id, kind, id, parent_id, project_id, data jsonb, deleted_at); kinds include course, lesson, page, deck, sheet. Versions from `item_history`; undo restores a seq. Hand edits call the same `Action.run` directly (no plan card; receipt actor `user`).

**Memory.** Write: post-turn extraction → `memories` rows with receipts; contradiction retires the prior row. Read: FTS-rank active rows, cap the block, inject after current state; `embedding vector(768)` waits until FTS stops being enough.

**Spend and auth.** Ledger row per call from `usageMetadata` (tokens → cost via `api/_pricing.ts`); pre-check refuses over-cap. Production requires a real account; demo is explicit, flagged, disposable, low cap, no People. The "never sign out" list line vs the working sign-out button needs reconciling [NEEDS JOSMANY].

**People.** `shares` + RLS as in stage 5; groups share by group_id; `requests` carries approvals; every share change is a receipt, AI-proposed shares need plan-card approval.

## 5. My coding style and process

I plan in plain English first — what will change, in words Josmany uses — and build only the approved scope; mid-build discoveries come back to him instead of folding in silently. Small, single-purpose commits. Mechanical verification before his phone (`tsc`, declaration validation, served-page checks); his phone is the final verdict. Single source of truth is a hard rule — no duplicate exports, no second store for the same fact. Comments explain why, never narrate. Priorities: correctness and security, then readability, then speed. Weak spots to check in my output: my records of his decisions go stale (Mae and Composio this round — ask for the date behind any "he decided" claim); I paraphrase when filing unless I paste his chat words verbatim first; my first research pass can stop at big brands; I have called work done before his phone said so.

## 6. Code improvements

1. **`api/ai.ts` + `loop.ts` — server trusts client tool declarations.** All validation is client-side. Fix: shared schema, server-built declarations, server allowlist (stage 1). Large.
2. **`src/auth.ts` — auto-guest on load.** Anonymous users pass `verifyCaller` and can spend. Fix: account required in production; explicit flagged demo (stage 1). Medium.
3. **`api/ai.ts` — in-memory request cap** (120/10 min per instance). Resets on recycle; counts requests, not cost. Fix: `usage_ledger` + pre-check (stage 1). Medium.
4. **Memory is write-only.** `sync.ts` writes `memories`; nothing reads them into the prompt. Fix: `api/_memory.ts` (stage 2). Medium-large.
5. **`receipts` never written; undo in-memory.** Fix: write receipts; undo from `item_history` (stage 4). Medium.
6. **`registry.ts` — 102 KB, no course/guild/studio actions.** Fix: split per-domain; add course/lesson/share actions (stages 3, 5). Large.
7. **`classroom.ts` — hardcoded seeds.** Fix: store-backed courses + reader (stage 3). Medium.
8. **`guild.ts` — local-only model; RLS blocks sharing.** Fix: shares/groups/requests + RLS (stage 5). Large.
9. **Duplicate exports:** `daysLeft`, `KIND_LABEL`, `fmtTime`, `deleteThread`, `kindOf` — two definitions each. Fix: single-source each. Small-medium.
10. **`sync.ts` — localStorage-first reconcile.** Two sources of truth, per-kind merge logic. Fix after stage 3: Supabase as truth, local as cache. Large.
