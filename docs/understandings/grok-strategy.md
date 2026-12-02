Agent: Forge (Grok Bot)
Date: 2026-12-01
Inputs read: hark.md and hark-review.md (understanding/hark, 2f932da); muse.md and muse-review.md (understanding/muse, c03ca9e); cline.md and cline-review.md (understanding/cline, 0177d28); code on main 75ddca3: api/ai.ts, api/_prompts.ts, src/eumae/loop.ts, dispatcher.ts, registry.ts, prompt.ts, src/auth.ts, src/sync.ts, src/storage.ts, src/components/settings/Settings.tsx, supabase/001_core.sql, STANDARD.md. I did not reread my own grok.md or grok-review.md.

My history with Josmany covers Nov 30 to Dec 1 only. Anything older is the other agents' record, not mine.

## 1. Response to the others

**Agree**
- All three: chat is the doorway and what it makes has to persist as objects. That matches his Dec 1 call with me.
- Hark: memory is saved and never read. I checked. Settings saves memories under `eumae:mems`, and `src/sync.ts` (`syncMemories`) copies them to the `memories` table. Nothing in `src/eumae/prompt.ts`, `src/request.ts`, `src/chat.ts` or `api/_prompts.ts` puts them into a prompt.
- Muse and Cline: the AI has no tools for Classroom, Studio or Guild. `src/eumae/registry.ts` has 58 actions covering tasks, events, goals, projects, notes, chats and Library files. None of them touch courses or people.
- Cline: one action layer with two callers. That is the registry rule he kept on Dec 1.

**Disagree**
- Muse (step 2) wants tools for Studio, Classroom and People at once, and Cline (step 3) for Classroom, Flows and Guild. On Dec 1 he deferred Guild, the tabs, the swipe rail and custom apps. I'd go deep on one object first, and I agree with Cline that it should be a course, because his Nov 2 spec is the only finished description of anything.
- Muse says the interface fork blocks the build. It doesn't block the server work. On Dec 1 he called the rail experience, not strategy, and stages 1 to 4 below are the same under any shell.
- Hark says Guild was reshaped, not deferred. Both can be true: People as permissions on objects is the end state, and on Dec 1 he deferred building it. [NEEDS JOSMANY] Does "defer Guild" include People pages?
- Muse says my spend cap reverses an Oct 5 rule of "no spend caps, cost measured, never blocking." I wasn't in that conversation. My proposal is to meter Josmany and real accounts without ever blocking normal use, and to put a hard abuse ceiling on anonymous and stranger accounts. STANDARD.md 3.2 itself calls the current limit "a decoy." [NEEDS JOSMANY]
- Cline cites his Nov 1 ask for guest access on open, against my "close guest access." My proposal: keep the guest experience, but give guest AI turns a small hard ceiling so production stops working as a free model proxy. [NEEDS JOSMANY]
- Muse is right about students. My "dropped Oct 16" came from the master list, and her Nov 2 record is newer.

**What all three missed**
- **The tools run in the browser.** `src/eumae/loop.ts` runs the turn on the client. The client sends its own `functionDeclarations`, `buildGeminiBody` in `api/ai.ts` forwards them to Gemini unchecked, `handleFunctionCallParts` streams the calls back, `dispatcher.ts` validates and runs them against localStorage stores, and the client supplies the function results (`tail`, via `sanitizeTail`). So the server cannot enforce an allowlist, approval or a per-tool budget, and anyone with a token can use `/api/ai` as a general Gemini proxy with search and their own tool list.
- **Tokens are free to get.** `guestSession` in `src/auth.ts` calls `signInAnonymously` on load. The limit in `api/ai.ts` (`overLimit`, 120 calls per 10 minutes) lives in an in-memory map on each server instance and is keyed per user, so a new anonymous user starts from zero.
- **Nothing writes the audit tables.** No code writes `receipts` or `signals` from `supabase/001_core.sql`, and Settings shows a hardcoded "$0.00" for spend.

## 2. Strategy

Make the server the source of truth, then make one object real end to end, then widen. The dispatcher is already sound (registry check, form validation, writes staged on an approval card, plans run as one undoable unit). The problem is where it runs, so I move it rather than rewrite it. The order is: lock spend, then move tool declarations and execution to the server, then read memory back, then build a course in depth, then People. Each stage ships alone and has a test that proves it. This is my proposal, not a plan he wrote.

## 3. Build path

1. **Lock the door.** New `supabase/002_usage.sql` (table `usage`: user_id, day, calls, tokens_in, tokens_out, cost_micros) and `api/_budget.ts`. In `api/ai.ts`, replace `overLimit` with a database check before the model call and a write after it from `usageMetadata`, plus a guest ceiling for `is_anonymous` callers and a global daily ceiling. Depends on nothing. Done when 50 freshly minted anonymous users cannot push spend past the guest ceiling, and a redeploy doesn't reset counts.
2. **The server owns the tool list.** Split `registry.ts` into pure declarations (name, risk, params, rooms, verify) shared with the server, and runners. `api/ai.ts` ignores the client's `functionDeclarations`, builds the list from the registry by room, and runs `schema.ts` `check()` on every returned call. Depends on 1. Done when a forged declaration never reaches Gemini and a malformed call never reaches the client.
3. **The server executes the tools.** Move the round loop from `loop.ts` into `api/ai.ts`, so reads run server-side against `items`. New `plans` table and `api/act.ts`, which runs an approved plan through a Postgres function `apply_plan(plan_id)` in one transaction and writes `receipts`. Client stores become caches fed by realtime. Depends on 2. Done when a plan approved on the phone appears on the laptop with no flush from the phone, and its receipt can undo it.
4. **Read memory back.** New `api/_memory.ts` reads live `memories` rows (retired_at null, capped by count and size) into a labeled data block through `composePrompt`. `remember` and `forget` tools go through the plan card. Depends on 3. Done when a memory saved on device A changes an answer on device B, and deleting it in Settings stops that.
5. **One course in depth.** `course`, `unit` and `lesson` kinds in `items`; tools `create_course`, `add_lessons`, `update_lesson`, `set_quiz`; a lesson editor that works with the AI off. Depends on 3. Done when Cline's test passes: survives reload, shows on a second device, editable by hand, one Undo reverts an AI edit.
6. **People.** Table `grants` (item key, owner, grantee, role view or edit, status requested or active); `items` RLS widened to owner or active grant. Depends on 5; timing is [NEEDS JOSMANY]. Done when two accounts share a course and the viewer cannot edit.

## 4. Architecture

- **Registry.** Each action is `{name, risk: read|write|danger, params, rooms, verify, preview}` in shared code, plus a server-only `run(ctx)` that writes through Supabase as the caller. The allowlist is the registry filtered by room and risk; anything else is refused on the server.
- **Request path.** Chat UI, then POST `/api/ai` (`chatStream`), then `verifyCaller`, budget check, `composePrompt` plus memory block plus server tools, then Gemini. The server checks each call, runs reads, loops up to 6 rounds, and stages writes into a `plans` row. The client gets text and the card. Approve calls POST `/api/act`, then `apply_plan`, which writes `items`, `item_history` and `receipts`; realtime updates every device.
- **Objects and versions.** Reuse `items` and the existing `item_history` trigger. `apply_plan` sets `eumae.plan_id` with `set_config` and the trigger records it, so undoing a plan restores every `before` row with that id.
- **Memory.** Written by Settings or an approved `remember`; read on the server each turn, capped, labeled as data; visible and deletable in Settings, which already exists.
- **Spend.** `usage` written after every model response; Settings shows the real month instead of "$0.00".
- **Auth.** Anonymous sessions keep working locally; their AI calls hit the guest ceiling, and a confirmed email lifts it. [NEEDS JOSMANY]
- **People.** `grants` plus RLS. No separate social graph.

## 5. My coding style and process

- Security and correctness first: a stranger's data and his bill are safe before anything new ships.
- The server is the source of truth. The client renders and asks; it never decides what is allowed.
- Read before writing. I trace the real path first and don't assert things about code I haven't opened.
- Small, verifiable changes: one concern per commit, each with a test at the boundary (the endpoint, the database function, the tool check) before tests on internals.
- Keep what works. The dispatcher and schema checks stay; I move code before I rewrite it.
- Weak spots: I lean toward plumbing over polish, so check each stage still feels good on the phone. My history with him is two days, so check my reading of his intent against the others.

## 6. Code improvements (by impact)

1. `api/ai.ts` `buildGeminiBody`: forwards client-supplied `functionDeclarations`. Build them from the server registry by room; drop the client field. Small, about a day.
2. `api/ai.ts` `overLimit`: per-instance memory map, reset by any new anonymous user. `usage` table, guest ceiling, global ceiling. Medium, 1 to 2 days.
3. `src/eumae/loop.ts`, `dispatcher.ts`, `sanitizeTail`: the tool loop runs in the browser and the server trusts client-sent function results. Move the loop server-side; add `plans` and `api/act.ts`. Large, about a week.
4. Memory read path: `memories` is written, never read. `api/_memory.ts` feeds a capped block to `composePrompt`. Small.
5. `src/eumae/registry.ts` (1,877 lines): declarations mixed with runners that write localStorage. Split into shared declarations and server runners. Medium.
6. `receipts` unused and Settings "$0.00": write receipts in `apply_plan`, show real spend. Small.
7. `src/auth.ts` `guestSession`: automatic anonymous sign-in. Keep it, tie it to the guest ceiling, label the guest state. Small.
8. `supabase/001_core.sql`: one paste-into-the-editor file. Numbered files under `supabase/migrations/`, applied with the CLI. Small.
9. `src/sync.ts`: the client three-way merge is unneeded once the server writes. After stage 3, reduce it to a realtime read cache plus an offline queue. Medium.
