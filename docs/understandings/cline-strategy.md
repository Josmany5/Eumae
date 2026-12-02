Agent: Cline (VS Code coding agent, Claude-based)
Date: 2026-12-01
Inputs read: `grok.md` + `grok-review.md` (understanding/grok, a868a22); `hark.md` + `hark-review.md` (understanding/hark, 2f932da); `muse.md` + `muse-review.md` (understanding/muse, c03ca9e); `cline.md` + `cline-review.md` (understanding/cline, 0177d28); main 75ddca3. Repo: `src/eumae/{registry,dispatcher,loop,prompt,schema}.ts`, `api/{ai,_prompts}.ts`, `supabase/001_core.sql`, `src/{sync,auth,classroom,guild,request}.ts`, `src/components/settings/Settings.tsx`.

## 1. Response to the others

**Grok** is right that security comes first, and I can name the cause he couldn't: `api/ai.ts` forwards whatever `functionDeclarations` the browser sends (`src/request.ts:179` calls it a pass-through), and `overLimit()` (`ai.ts:74`) is a per-instance `Map` (`:57`) that a cold start erases and that counts requests, not tokens. So any anonymous guest can use his key as a general Gemini proxy. I disagree with his order: closing guest *signup* hits Josmany's Nov 1 ask for guest-on-open, and a spend cap fixes the abuse without touching it. [NEEDS JOSMANY]

**Hark** is right that manual-first and one-object-deep precede surface, and he corrected me fairly: guest sign-in exists (`src/auth.ts:192`, `:301`), so my "no sign-in page" line was wrong about today's code. I disagree that I72 is next build — the newer Dec 1 deferral wins, and nav is CSS, not the product.

**Muse** is right that Mae has no hands on the pitch screens, and the code says it louder: all 58 registry actions are task/event/goal/project/note/list/file/chat, and `PROMPTS.eumae` (`api/_prompts.ts`) tells the model outright "You can't yet act on flows, Studio, Classroom, Guild messages or settings." I disagree that memory *format* must be ruled first — the table already has `text`, `retired_at` and an FTS index, so reading the newest rows in is small and reversible.

**What all four missed,** including me until this pass: memory is written and never read. `src/sync.ts:406-534` writes `memories` and retires rows; nothing reads them into a turn — `prompt.ts:18` sends counts and a clock. Nearby: `receipts` and `signals` exist and nothing writes them, and Settings prints a hardcoded `$0.00` for the month (`Settings.tsx:702`).

## 2. Strategy

Ship the honest loop before any new surface: the server owns the tools and the meter, one object type (a course) goes end to end through the registry so chat creates what a hand can edit, memory is read back into every turn, and People becomes a permission on rows rather than a room. Nothing below depends on nav, naming, or the interface fork. The order is my recommendation, not something he wrote.

## 3. Build path

1. **Server owns tools and spend.** Files: `api/ai.ts` (reject unknown tool names, meter `candidatesTokenCount` at `:419`), new `api/_tools.ts` (the 58 names + param schemas), `api/_prompts.ts` (cap the `context` it appends at `:152`), `src/request.ts` (stop sending `functionDeclarations`), new `supabase/002_usage.sql`. Depends on nothing. Done when a request naming a tool that isn't in `_tools.ts` gets 400, and a second device hits the daily cap, not just a warm instance.
2. **Memory read path.** Files: `src/eumae/prompt.ts` (`knownFacts()` above `currentState()`), `src/chat.ts` (pass it as context, not as instructions); Settings delete already retires rows. Depends on 1 for the length cap. Done when he states a preference, opens a new chat, and it's applied without repeating.
3. **One object: a course.** Files: `src/eumae/registry.ts` (`create_course`, `add_lesson`, `update_lesson`, stored as `items` kind `'course'` — no migration), `src/classroom.ts` (stop serving the hardcoded "AI Engineering" fixture at `:46-60`, read stored courses), `src/components/shell/FileDetail.tsx` for reading a lesson. Depends on 1. Done when chat creates a course, it survives reload and a second device, he edits a lesson body by hand, and the AI adds lesson 2 without rewriting it.
4. **Versions and undo on objects.** Files: `src/sync.ts` (read `item_history`), new `restore_item_version` action, a select on `item_history` (policy `own_history` already allows own rows). Depends on 3. Done when an AI edit is undone from the other device.
5. **People as permissions.** Files: new `supabase/003_shares.sql` (`shares` + RLS), `src/guild.ts` reduced to reading it, `src/components/shell/guildWidgets.tsx`. Depends on 3. Done when two accounts share one course and view-vs-edit is enforced by the database, not the UI.

## 4. Architecture

**Registry.** `Action { name, risk, description, params, verify?, preview?, declares?, run }` (`registry.ts:78`), 58 of them; `declarations()` (`dispatcher.ts:77`) makes the Gemini schemas. Keep `run()` in the browser — it writes through `src/storage.ts`. Move `name + risk + params` into `api/_tools.ts`, have the server build declarations itself, and re-check every returned call with the same validator (`schema.ts:40` `check`, copied to `api/_schema.ts`, one source for both). An unknown name is dropped with a `functionResponse` and never reaches `dispatch()`.

**Request path.** ChatScreen → `runEumaeTurn` (`loop.ts:58`) → `withEumae` (`:39`) sets context and declarations → `streamChat` → POST `/api/ai` → `verifyCaller` (`ai.ts:83`, 401) → spend check → `composePrompt` (`_prompts.ts:102`) → Gemini SSE → `reply.calls` → `dispatch()` (`dispatcher.ts:145`): reads run at once, writes stage on a Plan → card → `executePlan()` (`:293`) → `run()` → storage + `sync.ts` upsert into `items` → results as `functionResponse` in `tail`, max 6 rounds.

**Object model.** `items(user_id, kind, id, project_id, data jsonb, created_at, updated_at, deleted_at)` PK `(user_id, kind, id)`; `item_history(seq, user_id, kind, id, op, before, after, at)` filled by trigger `log_item_change()`; `memories(id, user_id, scope, text, source, confidence, embedding vector(768), retired_at)`; `receipts` and `signals`, both unused. Versions already exist — the trigger captures before/after; only a reader is missing.

**Memory.** Write: `sync.ts:406+`; retire = `retired_at`. Read: new, in `currentState()` — newest N where `retired_at is null`, capped server-side. No embeddings until plain search fails on volume.

**Spend.** `ai_usage(user_id, day, requests, tokens_in, tokens_out, cents)` with a `check_spend(uid)` RPC doing an atomic upsert-and-read; the server reads before forwarding and writes from `usageMetadata` after. Anonymous users get a smaller cap in the same table.

**Auth.** Guest = an anonymous Supabase user (`auth.ts:192`), so it already has a `user_id` and every table already keys on it. Nothing is shared between users today, which is why People needs its own table.

**People.** `shares(kind, id, owner_id, grantee_id, perm 'view'|'edit')` plus an added `items` RLS branch for edit grants; the Guild pinned note and thread ride on the same rows. Sharing stops being a screen and becomes a row.

## 5. My coding style and process

I read the whole call path before touching a file, make one concern per commit with the reason in the message, and verify with `npm run build` (`tsc --noEmit` + vite) plus the matching `checks/*.mjs` before I say anything is done. I check claims by running code, not by rereading it — that's how I found the in-memory limiter and the memory write-with-no-read. Diffs stay small; no refactors on the way past. Order: correctness, security, simplicity, speed. Weak spots: long comments, long documents, and trusting a first read too fast — I corrected my own guest-sign-in claim this session. Check that every code claim has a file:line, and that "missing" was grepped for first.

## 6. Code improvements, by impact

1. **`api/ai.ts` + `src/request.ts`** — the client picks the tools, and `overLimit` is in-memory and counts requests, not tokens. Fix: server-owned declarations, a per-user daily token cap in `ai_usage`, drop `functionDeclarations` from the wire. One day.
2. **Memory never read** — `sync.ts` writes it, `prompt.ts` doesn't read it. Fix: `knownFacts()` above `currentState()`, capped. Three hours.
3. **`src/classroom.ts` is a fixture** — 300 lines of hardcoded chapters, quizzes and flashcards shown as if it were the product. Fix: read `items` kind `'course'`; until then, label it demo. One day.
4. **`receipts`/`signals` unused, `$0.00` hardcoded** (`Settings.tsx:702`). Fix: write a receipt row in `executePlan()`, compute the month from `ai_usage`. Half a day.
5. **Registry blind to the pitch screens** — 58 actions, zero for courses or People; the prompt admits it. Fix: the three course actions from stage 3. A few hours.
6. **Undo doesn't cross devices** — `item_history` is written, never read; `src/log.ts` keeps a log in memory only. Fix: read history, add `restore_item_version`. Half a day.
7. **Migration hygiene** — one `001_core.sql`, no 002+, nothing checks it. Fix: numbered files plus `checks/sql.mjs`. Two hours.
