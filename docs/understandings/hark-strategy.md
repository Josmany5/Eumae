Agent: Hark (Hark routes across several models; I can't see which one wrote this)
Date: 2026-12-01
Inputs read: understanding/grok a868a22 (grok.md, grok-review.md); understanding/muse c03ca9e (muse.md, muse-review.md); understanding/cline 0177d28 (cline.md, cline-review.md); understanding/hark 2f932da (hark.md, hark-review.md); main 75ddca3: src/eumae/* (registry.ts, dispatcher.ts, loop.ts, prompt.ts, schema.ts), api/ai.ts, api/_prompts.ts, src/auth.ts, src/sync.ts, supabase/001_core.sql (the only migration), src/classroom.ts, src/guild.ts, src/components/settings/Settings.tsx.

## 1. Response to the others

Agree:
- Grok (grok.md, grok-review.md): the door, the bill and server-side tool checks come before any new surface. Grok is right that I led with memory wiring. I now put memory fourth.
- Cline (cline.md): "one action layer, two callers." That is the registry rule. src/eumae/registry.ts already has 58 actions; the gap is that they run in the browser.
- Muse (muse.md) and Cline: no action touches courses or sharing.
- Cline (cline-review.md): keep the Nov 2 lesson page. In my plan a course is an object with its own page, not a room and not a chat skill. His standing rules also belong in the master doc: mockups are guidance, no robot voice, no extra Library chrome, on-point tone.
- Muse (muse-review.md): I74's AI-made controls conflict with fixed shapes. My design uses fixed shapes, and I'd park I74 until one object works. The moat isn't ruled either; what I wrote from Nov 26–27 is a candidate.

Disagree:
- Muse says a spend cap reverses an Oct 5 "no caps" rule. The Dec 1 decisions in this brief ask for one, and newer wins. The amounts are his call. [NEEDS JOSMANY]
- Muse says "Mae" survives as an internal nickname. My record is his Oct 22 call (company, app and assistant are all Eumae), and the code rename is 85f4190. [NEEDS JOSMANY] if Mae stays anywhere.
- Cline sets his Nov 1 guest-on-open ask against Grok's lock. Dec 1 is newer: production closed, capped demo allowed. The demo is how the Nov 1 ask survives.
- Cline (cline.md) says there's no guest or sign-in page. src/auth.ts signs every new visitor in anonymously on open (`guestSession` → `signInAnonymously`), and Settings has sign-in. So any stranger gets a real token today.
- Muse's Dec 11 YC date and Nov 3 "backend before surface" aren't in my history; I can't confirm either.

What all of us missed (from the code):
- api/ai.ts passes the browser's `functionDeclarations` to Gemini as sent, and calls run in the browser (src/eumae/dispatcher.ts). Server validation means moving execution to the server.
- `overLimit` in api/ai.ts is an in-memory request count per serverless instance (120 per 10 min). It isn't cost, and each instance counts on its own.
- Memory is saved (Settings → `eumae:mems` → `memories` via src/sync.ts) but never read into a prompt. `currentState` (src/eumae/prompt.ts) sends only counts.
- src/sync.ts keeps classroom, guild, library and dash as one JSON blob per user (`single: true`). Versions and sharing can't work on blobs.
- I can't see whether 001_core.sql has run on production, or whether anonymous sign-ins are on there. [NEEDS JOSMANY]

## 2. Strategy (my proposal)

Make the server the only place anything real happens, then make one object real on top of it. Today the browser holds the data, runs the tools and picks what the model sees; the server is a key proxy. So: lock the door and the bill, move the registry to the server so every call is checked against the caller's own rows, give memory a read path, then ship the course as the first object the AI creates and the user edits by hand, with versions and undo. People comes last, as shares on objects. Nothing on the Dec 1 deferred list gets built.

## 3. Build path

1. **Close the door.** src/auth.ts: no automatic `signInAnonymously` unless `VITE_GUEST_MODE=demo`; demo guests get tier `demo`, seeded data, a tiny cap, wiped after 24h. Supabase: email confirmation on. Depends on: nothing. Done when: a fresh browser can't get an AI reply without a confirmed email, and a demo guest is refused past its cap.
2. **Spend cap.** supabase/002_usage.sql: `usage_events(user_id, at, action, model, input_tokens, output_tokens, cost_micros)`, `user_limits(user_id, tier, daily_micros, monthly_micros)`, function `budget_left(uid)`. api/ai.ts: `checkBudget(userId)` replaces `overLimit` before every call (chat, chatStream, speak, generateImage); `recordUsage()` after, from Gemini's `usageMetadata`. Depends on 1. Done when: a $0.05 test cap returns a plain 402 on every instance.
3. **Registry on the server.** Split registry.ts into shared/actions (name, params, preview) and api/_run (runners). New api/_tools.ts builds the declarations from `REGISTRY`; the client's list is ignored. api/ai.ts runs the tool loop: `check()` (schema.ts) + `verify`, reads run on `items` with the user's JWT (RLS), writes are staged in a `plans` row. Approve posts to api/plan.ts, which runs the steps and writes `receipts`. Screens call `POST /api/act`, same path. Depends on 2, 001 live, sync flushed. Done when: a forged call with an unknown tool or another user's id is refused, and checks/eumae.mjs passes against the server runner.
4. **Memory read.** SQL `memory_context(uid, q)`: live `memories` rows (`retired_at is null`), recent plus full-text match, top 20, added to the prompt as data in api/_prompts.ts. Actions `remember`, `list_memories`, `forget_memory`. Logbook → Memory lists every row with its source and a delete. Depends on 3. Done when: a fact saved on the phone changes an answer on the laptop, and deleting it stops that.
5. **The course, end to end.** supabase/003_objects.sql (below). Actions `create_course`, `add_lessons`, `edit_lesson`, `add_quiz`, `record_answer`. A course page with lesson reader and inline editor (ItemFields.tsx pattern). Depends on 3. Done when: one sentence makes a course that survives reload, opens on a second device, edits by hand with the AI off, and Undo reverts the AI's last edit.
6. **People as permissions.** supabase/004_shares.sql, actions `share`, `unshare`, `request_access`. Depends on 5. Done when: a viewer can't edit, an editor's change shows for both.

## 4. Architecture

- **Registry:** `{ name, risk: 'read'|'write'|'danger', params, verify(args, ctx), preview(args), run(args, ServerCtx) }`, with `ServerCtx = { userId, db (JWT client), refs }`. The server allowlist is `REGISTRY` itself, checked in api/ai.ts and api/act.ts. The browser never sees `run`.
- **Request path:** ChatScreen → `runEumaeTurn` (loop.ts, slimmed to streaming and rendering) → POST /api/ai → `verifyCaller` → `checkBudget` → `composePrompt` + `memory_context` → Gemini with server declarations → tool calls checked and run server-side, up to `MAX_ROUNDS` → stream text and plan id → `recordUsage`. Approve → api/plan.ts → `receipts` → realtime pushes `items` to every device.
- **Objects:** `objects(id, owner_id, kind, title, data, version, updated_at, deleted_at)`, `object_versions(object_id, version, data, actor 'user'|'eumae', receipt_id, at)`, `lessons(id, object_id, ord, title, body_md, done)`, `quiz_items(id, lesson_id, q, choices, answer, last_result)`. Undo writes the previous version as a new one; nothing is hard-deleted. Tasks, events, goals, notes and projects stay in `items`.
- **Memory:** write via `remember` or Settings to `memories` with `source`; read via `memory_context()` every turn; delete sets `retired_at`.
- **Spend:** one `usage_events` row per model call, summed in SQL against `user_limits`, so every instance agrees. Cap amounts [NEEDS JOSMANY].
- **People:** `shares(object_id, grantee_id, perm 'view'|'edit', granted_by)` and `share_requests(object_id, requester_id, status)`. RLS on `objects`: the owner, or a share; updates need `perm = 'edit'`.

## 5. My coding style and process

What matters most to me: the app never claims more than it does. Then correctness, security, and speed, in that order. I read the code a change touches first, repeat the ask back when it could mean two screens, keep each commit to one idea (usually under ~300 lines), and push to main because that's what he tests on his phone. Before pushing I run `npm run build` and checks/all.mjs, and I add a check for every bug I fix. Weak spots he should check: my comments run long (src/auth.ts is mostly prose); I can't see the app on his phone or the Vercel and Supabase dashboards, so I can't confirm env vars or that a migration ran; and I've changed more than he asked before (the Oct 24 font bump he reverted). Every "done" from me should come with a commit hash and something he can tap to test.

## 6. Code improvements, by impact

1. **api/ai.ts tool path.** Problem: client-sent declarations go to Gemini unchecked, and tools run in the browser. Fix: stage 3. Large.
2. **src/auth.ts `guestSession`.** Problem: every visitor becomes a real user who can call the AI. Fix: stage 1. Small.
3. **api/ai.ts `overLimit`.** Problem: a per-instance request count, not cost. Fix: stage 2. Medium.
4. **src/eumae/prompt.ts `currentState`.** Problem: saved memories never reach the model. Fix: stage 4. Small to medium.
5. **src/sync.ts `single: true` kinds.** Problem: one blob per user, so the last write wins across devices. Fix: per-object rows, starting with courses. Medium.
6. **api/_prompts.ts.** Problem: the "what you can't do yet" lines are hand-written and will drift from the registry. Fix: generate them from `REGISTRY`. Small.
7. **src/guild.ts.** Problem: seeded fake people, threads and marketplace rows that look real. Fix: label them as samples until shares exist, then remove them. Small.
8. **Long comment blocks** in auth.ts, ai.ts and sync.ts. Problem: they bury the logic. Fix: one-line comments, history in commit messages. Small, low risk.
