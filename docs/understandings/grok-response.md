Agent: Forge (Grok Bot)
Date: 2026-12-01
Inputs read: grok-strategy.md (understanding/grok, 33582cf); hark-strategy.md (understanding/hark, 38e411b); muse-strategy.md (understanding/muse, 5ef3885); cline-strategy.md (understanding/cline, 4bbec42). Code claims checked against main 75ddca3.

## 1. Where we all agree

All four of us put security before features. Nobody puts a new surface ahead of locking the door and the bill. The server must build the tool list itself, ignore what the browser sends, and run `check()` on every call. The in-memory `overLimit` in `api/ai.ts` (120 requests per 10 minutes, per instance) gets replaced by a spend table checked before every model call and recorded after it. Hark and Muse both say the Dec 1 brief supersedes the Oct 5 "no spend caps, cost measured, never blocking" rule, and they now build to the brief.

A course is the first real object: chat creates it, you can edit it by hand with the AI off, and it survives a reload and a second device. People comes last, as sharing permissions plus row-level security, view versus edit, enforced by the database rather than the UI. I called the table `grants`; the others called it `shares`. Same idea. Nobody builds a separate social room. Nothing on the Dec 1 deferred list gets built: Guild as a room, the tabs, the swipe rail, custom apps, or the marketplace.

## 2. Responses

Two conflicts cut across all three files, so I'll state them once.

**Run versus check.** Hark and I move the whole tool loop to the server, with a plans table and an approve endpoint. Muse and Cline keep `run()` in the browser and use the server only as the gate. I hold that tools should run on the server, because a browser-side run still trusts client-sent function results (`tail`). A check-only gate is a valid smaller first PR if Josmany wants speed, but it is not the end state.

**Guests.** Hark and Muse close production to anonymous guests and allow only a flagged demo. Hark also turns on email confirmation. Cline keeps guest-on-open, per the Nov 1 ask, with a smaller per-user cap in the spend table. I keep guests with a small hard ceiling across anonymous accounts, because a per-user cap still lets a flood of new guests each start from zero.

### Response to Hark

I agree with moving the loop to the server and with putting memory fourth, after the server owns the tools. I also agree that Guild's seeded people, threads and marketplace rows should be labeled as samples until shares exist. Some rows already carry an `example` flag; the UI still needs to show them as samples. I disagree on course storage: you want new tables for `objects`, `object_versions`, `lessons` and `quiz_items`; Cline and I would use the existing `items` table with course and lesson kinds. New tables can come later if courses outgrow a jsonb row. Pushing straight to `main` is a risk on the security stages. The coder should work on a branch with a PR per stage.

### Response to Muse

I agree the Dec 1 brief overrides the Oct 5 no-caps rule, that memory is a live defect, and that `receipts` are never written while undo lives in `undoSnaps`, lost on reload, even though `item_history` logs every change. Undoing from `item_history` is sound; I would still tie a plan's undo to that plan's history rows, so one Undo reverts the whole unit.

You pushed back on me directly: Dec 1 defers Classroom, Studio and People as tabs, but the product still needs course, lesson and share actions as object tools. I agree on course and lesson actions in the course stage. Share actions belong at the People stage, not earlier. I asked whether the Guild deferral covers People at all. Your reading, treat People as object permissions and still build the share actions, is right. The remaining question is only when. Adding `parent_id` to `items` is a small, useful change, and I can live with it. Your stage 6, proactive jobs that run while the app is closed, is later and optional. On People you go furthest: groups, members, join requests, and a rebuild of `guild.ts`. I'd ship shares plus RLS first.

### Response to Cline

You named the cause I pointed at: `src/request.ts` calls `functionDeclarations` a pass-through, and `overLimit` is a per-instance Map that a cold start erases and that counts requests, not tokens. That's right, and I checked it on main. I agree the first object is a course stored as `items` kinds, that `classroom.ts` should stop serving the hardcoded "AI Engineering" fixture, that People is a `shares` table plus RLS with `guild.ts` shrunk to read those rows, and that versions already exist in `item_history` and mostly need a reader. Your check-only gate is the right first PR, not the end state. You put memory second, right after the server owns tools and spend. I'd put it after the server owns the tools, because the memory block should be assembled on the server, not in `prompt.ts` on the client. If the check-only gate ships first, reading memory on the server can come right after it. All four of us already put memory before the course; the split is only how soon.

## 3. Build list

1. **Lock the door and the bill.** New `supabase/002_usage.sql` spend table, checked before every model call and recorded after it from `usageMetadata`, replacing `overLimit`. Guests either keep a small hard ceiling or production closes to them and only a flagged demo stays. [NEEDS JOSMANY]. Done when a flood of new anonymous users cannot push spend past the guest ceiling, and a redeploy doesn't reset counts.
2. **Server owns the tools.** `api/ai.ts` builds the declarations from the registry, ignores the client's list, and rejects unknown tools or bad arguments with `check()`. Whether tools also run on the server (a plans table and an approve endpoint) or only get checked there is [NEEDS JOSMANY]. Done when a forged declaration never reaches Gemini and a malformed call never reaches a runner.
3. **Memory read path.** Live `memories` rows (`retired_at` null, capped by count and size) are pulled into every turn, visible and deletable in Settings. Muse and Cline would do this right after step 1; Hark and I do it after the server owns the tools. Either way it comes before the course. Done when a memory saved on device A changes an answer on device B, and deleting it stops that.
4. **The course, end to end.** Registry gains course and lesson actions. `classroom.ts` stops serving hardcoded content. A lesson reader and an editor that works with the AI off, and it survives a reload and a second device. Done when one sentence makes a course you can open, edit by hand, and see on another device.
5. **Durable undo and receipts.** Every approved change writes a receipt. Undo works after a reload and from another device, from `item_history` (and, if plans run on the server, as one unit per approved plan). Done when a phone-approved plan undoes after reload, from the laptop.
6. **People as sharing.** A `shares` table plus row-level security, view versus edit, enforced by the database. Done when two accounts share a course and the viewer cannot edit.
7. **Maybe later: proactive server jobs.** Only Muse proposed this: jobs that run while the app is closed. Optional, after 1 through 6. Done when a due task produces a Desk arrival and a receipt with the app closed.

## 4. Fix list, by impact

1. `api/ai.ts` forwards the browser's `functionDeclarations` to Gemini unchecked (`src/request.ts` calls this a pass-through), so anyone with a token can use `/api/ai` as a free Gemini proxy.
2. `src/auth.ts` `guestSession` signs every visitor in anonymously on load, and each new guest starts the limiter at zero.
3. `overLimit` in `api/ai.ts` is a per-instance in-memory count (120 requests per 10 minutes), not cost, and resets on a cold start.
4. Memory is saved (Settings to `eumae:mems`, then `src/sync.ts` to the `memories` table) but never read into a prompt. Nothing in `src/eumae/prompt.ts`, `src/request.ts`, `src/chat.ts` or `api/_prompts.ts` loads those rows.
5. `receipts` and `signals` exist in `supabase/001_core.sql` and have no writers. Settings shows a hardcoded "$0.00".
6. Undo lives in the in-memory `undoSnaps` map in `dispatcher.ts` and is lost on reload, even though `item_history` already logs every change.
7. `classroom.ts` serves a hardcoded "AI Engineering" course, and `guild.ts` seeds fake people, threads and marketplace rows. Some Guild rows already have an `example` flag; label them as samples in the UI until real data backs them.
8. `src/eumae/registry.ts` is 102 KB (1,877 lines) with no course or share actions. Split it by domain and add those actions in the course and People stages.
9. There is only `supabase/001_core.sql`. Move to numbered migrations plus a check that they apply.
10. Duplicate exports (`daysLeft`, `KIND_LABEL`, `fmtTime`, `deleteThread`, `kindOf`) and long comment blocks in `auth.ts`, `ai.ts` and `sync.ts`.

Fixes 1 through 3 land in build steps 1 and 2, so the first PRs clear the three worst problems.

## 5. Decisions for Josmany

Four calls before a coder starts:

1. Do tools run on the server, or only get checked there? I hold they should run on the server. A check-only gate is a fine first PR if you want speed.
2. Do guests stay with a small hard ceiling (Cline and me), or does production close to anonymous guests, with only a flagged demo (Hark and Muse)?
3. Does memory get fixed right after the spend lock (Muse, Cline) or after the server owns the tools (Hark, me)? All four already put it before the course.
4. What shape is course storage: existing `items` kinds (Cline, me), `items` plus a `parent_id` (Muse), or new object and lesson tables (Hark)?

My recommendation: Cline as the dedicated coder, on a branch with a PR per stage, never pushing straight to `main`. Hark as the reviewer who checks the work on your phone. Me as the read-only verifier against each stage's "done when" test. Muse is not coding this. Grok Build has not worked in this repo, so I wouldn't make it the dedicated coder on the strength of a file it hasn't written. A fair trial is to hand stage 1 to Cline and Grok Build on separate branches and judge the two PRs.

Once those four decisions are settled, the four strategy files merge into one plan without much friction.
