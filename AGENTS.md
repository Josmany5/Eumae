# AGENTS.md — handoff for the next agent

Read this before touching anything. It is the state of the world: what exists,
what is verified, what is decided and why, what is deliberately *not* built yet,
and what to do next. Product truth — what Eumae is, how it works, what we
keep vs cut — lives in `VISION.md`. Read that before the old docs.

Repo: `github.com/Josmany5/Eumae` — a solo project. The owner is a designer and
product thinker, not a career engineer: explain trade-offs in plain language,
skip jargon, and never state something as working unless you actually ran it.

## 0. Start here (handoff, 2026-12-25)

The long sections below are history and reference; parts are stale (§3, §6–§8
predate the server migration — where they conflict with this section, this
section wins). For the current truth read, in order:

1. `VISION.md` §11 — the 2026-11-26 decisions: objects not modes, three hand
   editors, Desk as a view not a launcher, lenses not learning paths, one
   validated course call, memory read on the server.
2. `AUDIT.md` — what actually works, row by row, with file:line evidence.
3. `STANDARD.md` Part 5 — the order of work. Stage 0 is done except switching
   off open signups in Supabase (owner's dashboard click) and the shared spend
   limit.
4. `IDEAS.md` I44–I64 — the owner's full list, transcribed, plus the new ideas.

**State at `4ef1b4a` (history; today is the S0–S7 entry below):** 27/27 checks
passed then (`node checks/all.mjs`; `check:models` skipped without a Google key).
Eumae has 58 tools (then `src/eumae/registry.ts`; now `api/_tools/registry.ts`):
tasks, events, goals, projects, notes, lists, subtasks, chats, Library. It cannot
yet act on Flows, Console layout, Studio, Classroom, Guild or settings.
Sync to Supabase is live for 16 kinds + memories (`src/sync.ts`); guests signed in
anonymously (`0149b2f`) until 2026-12-16.

**Changed since `4ef1b4a` — no guests (2026-12-16, `5d96be7`).** Josmany's call:
the door is a sign-in screen. `src/components/SignIn.tsx` (107 lines) is the whole
of what a signed-out visitor sees; `App` in `src/App.tsx` renders `<Shell />` —
boot, the stores, `startSync`, every screen — only when `useAuth()` says
`signed-in`. `src/auth.ts` creates no anonymous users and signs out a guest session
left behind by an older build (`isGuest`, `evictGuest`); `api/ai.ts`'s
`verifyCaller` refuses an anonymous user or one with no email with the same 401 it
sends to no token at all; Settings → Security keeps only who is signed in and Sign
out. `checks/door.mjs` (`npm run check:door`, 29 verdicts) holds all four shut.
Checks: **28** (27 + `check:door`); `npm run build` green. `pre-signin` tags the
commit before the change (`466ffba`).

**Changed since then — the usage meter (2026-12-16, tag `pre-meter`).** The
in-memory 120-requests/10-minutes limiter is gone from `api/ai.ts`
(STANDARD.md 3.2 is closed): every AI call that succeeds now writes one row to
`public.ai_usage` — who, when, action, model, tokens / image tokens / chars /
ground searches, and `cost_usd` — priced in **one** place, `api/_usage.ts`, from
Google's list prices read 2026-12-16 (per 1M tokens; Chirp 3: HD $30 per 1M
characters; a grounded search is $14/1,000 after 5,000 free a month on 3.x, or
$35/1,000 after 1,500 free a day on 2.5 — the free pool is counted across the
whole account so users are never charged for a free search; Best doubles on
2027-01-01 and the table is dated so a call's own day picks its row). Each
signed-in person gets **$2/month** of real spend: `api/ai.ts` reads the month's
sum before any key is used, answers **503** when the sum can't be read (never
runs unmetered) and **429 `{ code: 'usage_exhausted', refillsAt }`** once spent
≥ $2. `verifyCaller` moved to `api/_caller.ts` (shared with the new
`GET /api/usage`, which answers only `{ usedPct, refillsAt }`).
**No dollars reach the browser, and can't be pulled from Supabase either:**
`supabase/002_usage.sql` turns RLS on with *no policies* and revokes
public/anon/authenticated; only `SUPABASE_SERVICE_ROLE_KEY` (new, server-only
Vercel env var) reads or writes the table. The app shows a percentage: Settings →
Usage (bar, refill date, Add more usage / Upgrade membership — both "coming
soon" toasts for now, a personal warning line saved **on the device only**) and
a slim line under the composer (`src/components/shell/UsageLine.tsx`:
"42% used · Refills Jan 1"); running out shows a friendly card in the chat with
the same two doors, and logs a plain row (not a red one). `checks/usage.mjs`
(`check:usage`, 49 verdicts, part of `check:all`/CI) runs the real cost math via
esbuild with Supabase stubbed, fails if any `action === '…'` branch skips
`recordUsage` (detector self-tested on a broken sample), if any model lacks a
price, wrong arithmetic, or if the no-dollars / locked-table rules are broken.
**Two owner clicks needed before this works live:** run `supabase/002_usage.sql`
in the Supabase SQL editor, and add `SUPABASE_SERVICE_ROLE_KEY` (Project
Settings → API → service_role secret) to the Vercel env. Until both are done,
AI calls answer 503 "Usage can't be checked right now". Could not be tested from
this machine: real Supabase sign-in + real Google calls (no keys locally).

**Changed since then — Eumae's turns moved to the server (S0–S7, 2026-12-18 to
12-21), then the turn log and the live test (12-24; HEAD `b783e01`).** Today:
**31 `check:*` scripts, 30 pass** under `node checks/all.mjs` (`check:models`
skips without a Google key; `check:server` 85 verdicts, `check:sync` 16);
`npm run build` green.
- **S0 (`07be854`)**: `checks/server.mjs` opens with the two source rules the
  device wipe rests on — every browser key under `eumae:`, one IndexedDB
  database (`eumae-uploads`).
- **S1 (`2d0f564`, `e44fc9d`)**: sign-out saves first (with real pending counts),
  then wipes the device to default (`src/wipe.ts`, `src/signout.ts`); sign-out
  ends this device's session only, and a tab that sees the session end stops
  writing and reloads.
- **S2 (`e44fc9d`)**: the price stays on the server — every built file in
  `dist/assets` is scanned for a dollar rate, a per-million unit or the price
  table.
- **S3a (`08db144`, `b3258de`, `3f78076`)**: the server picks the tools and
  screens every call (`api/_tools/catalog.ts`, `screen.ts`; pure modules spell
  their `.js`), the browser sends no declarations, and a refused call rides its
  frame. **S3b (`9b6626c`)**: one storage scope per request (`api/_scope.ts`,
  AsyncLocalStorage) and a 50-second deadline per `/api/ai` request.
- **The clock (`3f78076`)**: the prompt's time and date are values the browser
  sends (`today`, `mins`, `tz`, `now`); a turn that asks the time gets no
  `google_search`.
- **S4/S5 (`d74b8c7`)**: memory and CURRENT STATE come from the caller's own rows
  (`api/_memory.ts` reads `public.memories`; `api/_state.ts` builds the block
  from the caller's `items`). `src/eumae/prompt.ts` is gone; the browser sends
  no memory or state text (`checks/prompt.mjs` holds that). Settings flushes a
  memory at the tap; a save that cannot finish does not stop the turn.
- **S6/S7 (`107f12c`)**: the tool loop and every plan decision run on the
  server. `api/_tools/turn.ts` runs up to 6 rounds inside 40 s (one usage row a
  round); `api/_tools/rows.ts` reads/writes the caller's `items` (1,000 a page,
  4 MB a turn); `api/_tools/plans.ts` stages a plan in `public.plans` —
  **`supabase/003_plans.sql`** (table + `own_rows` RLS), **run by the owner
  2026-12-21** — and claims it with a conditional `pending → running` update.
  `api/act.ts` (+ `src/act.ts`, one POST) approves, cancels and undoes as the
  caller: steps are re-verified, a failure rolls everything back, Undo restores
  from `before` snapshots, a second tap runs nothing, another person's plan is a
  404, and the four device acts (skin, pin, download, open) ride back to the
  browser. `src/eumae/loop.ts` is a single POST now.
- **Deliberate behaviour change (owner's call):** `src/sync.ts`'s both-changed,
  equal-stamp tie now goes to the **server** — a stale tab cannot overwrite an
  approved write. The concurrent-edit side effect is accepted.
- **Confirmed live:** Approve and Undo work on the deployed site since
  `003_plans.sql`. Not yet watched live: a whole S6 tool turn end to end (local
  checks stub Supabase and Gemini — no keys on this machine).
- **S7 checks added 2026-12-21:** `s7-edited-steps-refused` (steps edited in the
  database are re-verified at approve), `s7-failing-step-writes-nothing` (a
  failing step leaves `items` untouched, no receipts, no rows to apply), and
  `service-key-only-in-meter-and-log` (only `api/_usage.ts` and, since 12-24,
  `api/_turnlog.ts` name the service key — each writes one RLS-locked table;
  every user-row query goes as the caller). The bundle tool-text scan was
  dropped — the catalog lives under `api/_tools/` and no tool text ships.

**Changed since then — Eumae's log and the live test (2026-12-24).** Step 1 of
"see what's really happening": nothing about how a turn behaves was changed.
- `api/_turnlog.ts` collects a trace through every chat turn (the tool loop in
  `api/_tools/turn.ts` and the plain paths in `api/ai.ts`) and writes ONE row to
  `public.turn_log` with the service key, before the last frame: the message,
  model, outcome (ok/card/refused/error/slow/too_many_rounds/empty), seconds,
  rounds, every tool call with its args and exactly what the model was told
  back, Google's finishReason, the card's lines, and the exact upstream error
  body. Only accounts on `LOG_EMAILS` (server env, comma list; the owner's
  address when unset) are logged. Keys/tokens are cut; the write gives up after
  2 s and never throws. **Owner click needed:** run `supabase/004_turn_log.sql`.
  RLS lets a person read only their own rows; nobody but the service key writes.
- Settings → Logs shows "Eumae's log" (`src/components/settings/TurnLog.tsx`,
  `src/turnlog.ts`) only when the account has rows: newest 50, tap for steps,
  Copy / Copy last 20 as plain text for pasting into a chat.
- `npm run live:test` (`scripts/live-test.mjs`, NOT a check — it costs money)
  sends ten real messages through the real endpoint to real Gemini on Auto and
  Best, with an in-memory account (`checks/_harness.mjs`, shared with
  `checks/server.mjs`) and the clock fixed at Tue 2026-12-22 10:00 New York,
  scores each, and writes `docs/live-results/<date>-<sha>.md`. The
  `live-test` GitHub workflow runs it on demand with `secrets.GEMINI_API_KEY`.

**Next, in this order:**
1. The live pass on the deployed site (owner, a couple of minutes): sign in →
   ask for a small task → the plan card appears and nothing is written →
   Approve → the row appears, Undo removes it → a second account gets "not found".
2. Long threads (AUDIT row 2): summarize before turn 25 drops turn 1.
3. Sync gaps (AUDIT row 10): uploaded files first, then Personalization,
   Automations, pinned project (threads are still device-only too).
4. Honesty on screen before any demo: Connectors "2 connected" and the two
   seeded automations (rows 11, 12) — wire or label them; Guild `?invite=` (13).
5. `by: 'you' | 'eumae'` on every write (I64) — cheapest trust feature.
6. The three editors (I63): lesson body, sheet grid, deck. Then Desk as a view (I57).
7. Tools still missing for parity: Flows (#64–71 in the owner's tool map) first.

House rules that still hold: the owner does not code; explain in plain words,
repeat a two-screen ask back before building, discuss scope before features,
small UI fixes ship directly, push to `main` (Vercel deploys), never call
something working unless a check or a person watched it.

**Changed on branch `redesign` — the new shell (2026-12-26, his spec).** Chat
is the centre and home base; the tab bar, the desktop sidebar, the phone Home
and Desktop Home tests (and their two Settings toggles) are gone. `src/App.tsx`
holds the shell: a menu drawer (top-left button or swipe right on chat) whose
pages push in full screen from the right (`PushPages.tsx`, back arrow, swipe
from the left edge); a right rail (wrench or swipe left: Desk, Today, Tasks,
Calendar, Notes, Goals, Projects, Flows) whose rooms open as bottom sheets,
half up by default (`RoomSheet.tsx`; a panel on the right at >= 900px); a
shortcut bar pulled up from the handle just above the composer
(`ShortcutBar.tsx`). The sheets render the existing pages unchanged
(`rooms.tsx`); Desk shows the office's old Desk block. Launchers stay open
under what they opened, so closing a page or sheet returns there; stacks cap
at 3. Eumae's office opens only where a page asks for it, or from the menu.
Gestures share `drag.ts`. Chrome styles: `src/styles/shell.css`. Navigation
only — the shell saves no data (the existing nav restore still reopens pages).

**The owner's standing rules (2026-12-21) — these outrank anything below:**
- **Never assume, ask first.** When a request leaves a choice open — a name, a
  path, two ways to do it — ask before building. The owner answers quickly; a
  wrong guess costs more than the question.
- **Harness over a bigger model.** Trust comes from the machinery around the
  model — checks, the plan gate, verify and Undo — not from a smarter model.
  When something goes wrong, look for the missing guard before a better prompt.
- **Lean checks: only for data loss, leaks or broken chat.** A new `check:*`
  earns its place only if it stops one of those three. Style preferences and
  busywork assertions do not. (That is why the S7 bundle tool-text scan was
  dropped: no tool text ships to the browser.)

**Send polish (2026-12-28, his pick from `public/mock-send.html`; spec
`eumae-send-study.md`).** A sent message rises from the composer line and pins
28px under the top bar (450ms, the study's `linear()` spring, cubic fallback;
`translate`, so it composes with the rail's `transform` on `.thread`). The room
under it is `.tailRoom`, sized only by `sizeRoom` in ChatScreen from offsets
(never rects/scrollHeight: a moving thread skews both), 0 on load and once the
reply fills the screen. The top bar floats over the thread (`.shChat > .shTop`
absolute, `--topH` measured) and messages fade under it with a mask. Thinking
is the three-dot wave on the reply line; Eumae replies have no card; streamed
words fade in through `src/components/ReplyBody.tsx` (markdown on every piece,
only new words animate, plain markdown again once settled). Send becomes Stop
while a reply arrives: an `AbortController` per turn rides `runEumaeTurn` →
`streamChat(…, signal)`, and a stopped reply keeps its words (`reply.stopped`,
no red log row). Icons under a just-finished reply stagger in (`.mrow.fresh`).
No options UI and no colour wash (his call).

---

## 1. What this is

Eumae is one window with six views — **Chat, Console, Studio, Library, Classroom,
Guild** — plus Settings, a right-hand panel, and a desktop rail carrying each
tab's second level of navigation. It is a React 19 + Vite 6 + TypeScript front
end, one server file (`api/ai.ts`, a Vercel function), and a Supabase client
dependency for accounts.

**Stage: pre-alpha (0.1).**

- **Real:** the shell, navigation (rail / drawer / tab bar / pages), Settings (22
  rows, 23 panes), the composer, the `+` menu, the right panel, the theme, the
  activity log behind Settings → Logs, the chat sender (real streamed replies
  via `/api/ai`), voice typing + read aloud, sign-in via Supabase, thread
  persistence in `localStorage`, uploads to IndexedDB with a Library list, and
  notes with list + detail pages.
- **Also real now (Oct 2026):** all six tab screens are real files (Console 151
  lines, Studio 401, Library 697, Classroom 385, Guild 127); Console's manual side
  (Today, Tasks, Calendar, Goals with milestones, Projects, Notes, Flows) with
  create/view/edit/delete, the shared ⋯ menu and Undo; the office panel
  (`Office.tsx`: Eumae · page tab · Desk · Logbook); Eumae's tools (`src/eumae/`); CI
  (`.github/workflows/ci.yml`).
- **Not real:** Studio artifacts, cloud persistence (everything local except
  auth + AI), the full harness (router, plan gate, verify), memory beyond the
  24-turn window, any test runner, any linter. `src/store/store.tsx`'s `EumaeState` is still an
  empty interface — see §4.14, it will not be filled.

### The culture of this codebase — match it

1. **Comments explain *why*, never *what*.** Read half a dozen before writing new
   ones. The house style is prose that names the bug, the mockup line, or the
   reasoning that produced the decision.
2. **One door per room.** One file input (`App.tsx`), one log writer
   (`src/log.ts`; everything else calls `logEv`), one reader per storage key.
   Twice now a control grew a second way to do the same thing, and that *was* the
   bug. Prefer shared context over a second path.
3. **Never invent data.** Where the mockup shows a fake password, a session list,
   a spend figure or fake log rows, this codebase shows the true state ("Local
   only", "Nothing logged here yet", "No charge today") and names the gap out
   loud. This is deliberate and repeated. Do **not** fill a screen with plausible
   mock data to make it look finished.
4. **Verify before claiming.** `npm run build` must be green (it type-gates).
   Behaviour claims were checked against the **built** `dist/index.html`, not only
   the dev server. Typechecking is not working.
5. **Announce the gaps.** Anything unfinished, unverified or assumed gets said
   plainly rather than glossed over.

---

## 2. Ground truth

### Code map (39,035 lines across src/ + api/, counted 2026-12-25)

That number is `find src api -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.css' \) | xargs wc -l | tail -1`: every TS, TSX and CSS line under the two directories, counted rather than remembered. Recount it when you touch this section; `checks/` is not counted. The 30 largest files:

| File | Lines |
| --- | --- |
| `src/styles/tokens.css` | 2658 |
| `src/components/shell/ItemTab.tsx` | 1427 |
| `api/_tools/registry.ts` | 1408 |
| `api/ai.ts` | 1224 |
| `src/components/settings/Settings.tsx` | 1057 |
| `src/screens/ChatScreen.tsx` | 1023 |
| `src/App.tsx` | 894 |
| `src/voice.ts` | 818 |
| `src/components/shell/Office.tsx` | 814 |
| `src/pages/ProjectPage.tsx` | 752 |
| `api/_tools/catalog.ts` | 741 |
| `src/pages/TasksPage.tsx` | 715 |
| `src/screens/LibraryScreen.tsx` | 702 |
| `src/sync.ts` | 697 |
| `src/components/shell/guildWidgets.tsx` | 612 |
| `src/pages/NoteViewPage.tsx` | 585 |
| `src/guild.ts` | 572 |
| `src/pages/CalendarPage.tsx` | 542 |
| `api/_tools/turn.ts` | 513 |
| `src/library.ts` | 503 |
| `src/components/shell/widgets.tsx` | 493 |
| `src/components/shell/PagedDash.tsx` | 474 |
| `src/studioGuide.ts` | 458 |
| `src/screens/ClassroomScreen.tsx` | 447 |
| `src/components/ItemMenu.tsx` | 433 |
| `src/flows.ts` | 429 |
| `src/chat.ts` | 390 |
| `src/studio.ts` | 381 |
| `src/components/shell/AddSheet.tsx` | 343 |
| `src/tasks.ts` | 332 |

(`src/components/shell/Timeline.tsx` ties at 332.) `src/styles/tokens.css` is in
the table now because this count includes CSS and the old one did not; it is all
tokens and component styles. Also: `src/pages/` (about 30 sub-pages, mapped in
`src/pages/index.tsx`), `src/screens/index.tsx` (TabId → screen). The older
per-file table that lived here described the 7,722-line app of early October and
was retired.

#### The server — `api/` (2,591 lines + `api/_tools/` 3,868)

| File | Lines | What it is |
| --- | --- | --- |
| `api/ai.ts` | 1224 | the AI endpoint: chat, chatStream, speak, generateImage; caller check, $2/month gate, 50 s deadline, the tool loop (through `_tools/turn.ts`), the clock from the values the browser sends |
| `api/_usage.ts` | 322 | the price book, the cost math, the service-key client (one of **two** files naming `SUPABASE_SERVICE_ROLE_KEY`, with `api/_turnlog.ts`) and every `ai_usage` read/write |
| `api/_prompts.ts` | 263 | Eumae's instructions — the browser sends a spec of values, never text that is obeyed |
| `api/act.ts` | 253 | POST /api/act — approve, cancel or undo a plan as the caller |
| `api/_turnlog.ts` | 209 | the turn's trace and its ONE `turn_log` row, written with the service key (`004_turn_log.sql`), 2 s cap, never throws |
| `api/_state.ts` | 95 | the CURRENT STATE block, built from the caller's own `items` rows |
| `api/_memory.ts` | 63 | the caller's live memories from `public.memories` (retired rows left out) |
| `api/_caller.ts` | 59 | `verifyCaller` (signed-in, non-anonymous people only) and `callerClient` (acts as the caller; RLS decides) |
| `api/usage.ts` | 42 | GET /api/usage — `{ usedPct, refillsAt }` and nothing else |
| `api/_cors.ts` | 33 | CORS for our own origin / localhost (shared by /api/ai and /api/act) |
| `api/_scope.ts` | 28 | one storage scope per request (AsyncLocalStorage) |

`api/_tools/` — Eumae's server side (moved out of `src/` in S3a–S7):

| File | Lines | What it is |
| --- | --- | --- |
| `api/_tools/registry.ts` | 1408 | every action: risk, form, `verify`, `preview` (plan-card lines), `run` |
| `api/_tools/catalog.ts` | 741 | the tool declarations the model is sent — name, risk, description, form, declared refs; imports only `./schema` |
| `api/_tools/turn.ts` | 513 | the round loop in `/api/ai`: up to 6 rounds, 40 s budget, one usage row a round, the trace `_turnlog.ts` writes |
| `api/_tools/dispatcher.ts` | 313 | the single door: reads run at once, writes stage on a plan; `executePlan` / `undoPlan` |
| `api/_tools/when.ts` | 261 | dates and times worked out by code from the person's words (`"tomorrow"`, `"7 pm"`) |
| `api/_tools/rows.ts` | 197 | the caller's `items` rows: paged reads, 4 MB a turn, strict scope, write-back and restore |
| `api/_tools/plans.ts` | 132 | `public.plans`: stage, read (caller only, own thread only), conditional claim (`pending → running`), finish |
| `api/_tools/schema.ts` | 125 | the form language and `check(p, v)` |
| `api/_tools/guess.ts` | 98 | flags a detail the person never said, so the model names it before approval |
| `api/_tools/screen.ts` | 51 | refuses an unknown name, a bad form or an unreadable date/time before dispatch |
| `api/_tools/clock.ts` | 29 | the person's clock for one turn (`withPersonClock`, `personNow`) — plugged into `src/clock.ts` so the server's UTC day never decides "Tomorrow" |

### Branches

- **Default branch: `main`** (as of Oct 2026; the only remote branch). Push to
  `main`; Vercel deploys it to https://eumae.vercel.app. The history below about
  `rebuild/0-foundation` and `stage/0-foundation` is kept for context only; those
  names are retired.
- **One line, two names — settled 2026-10-08.** There used to be a second line
  here, pushed from a clone that is not on this machine: `src/ai.ts` plus
  `ChatMarkdown.tsx`, and then sign-in removed (`12ebf0b` dropped the gate,
  `9a19872` deleted `src/components/auth/SignIn.tsx` and `src/supabase.ts`). The
  owner decided this line stands and the other was not worth keeping, so
  `stage/0-foundation` was **force-pushed onto this line's commit**: its old tip
  `9a19872` is referenced nowhere on GitHub now, no tag was kept, and the only
  label it has is the **local-only** `backup/stage-0-foundation` (never pushed,
  safe to delete — and the only surviving copy of that markdown renderer). Both
  remote branches point at the same commit on purpose: the branch Vercel's
  Production Branch setting is most likely pinned to now builds this line without
  anyone opening the dashboard. The merge that was never done is still not done —
  eight files used to conflict (`api/ai.ts`, `package.json`, `src/App.tsx`,
  `src/components/settings/Settings.tsx`, `src/components/shell/Composer.tsx`,
  `src/components/shell/icons.tsx`, `src/screens/ChatScreen.tsx`,
  `src/styles/tokens.css`, 22 markers), and the login question is now answered one
  way: this line keeps sign-in.
- **Two worktrees, one repository, and the other one is stale by design.**
  `~/Desktop/eumae` owns the `.git` and has `stage/0-foundation` checked out at
  `0560cdd` — 18 commits behind that name now — with an uncommitted `IDEAS.md`;
  `~/Desktop/eumae-rebuild` is a linked worktree on the default branch, and
  everything in this file was written there. Its pull is a plain **fast-forward**
  (`0560cdd` is an ancestor of this line, and none of these commits touch
  `IDEAS.md`), so that local edit survives it. That is not true of a clone left at
  their old tip `9a19872`, which is an ancestor of nothing here: it is diverged and
  would need a reset. Never move a ref another worktree has checked out, and leave
  its uncommitted files alone.
- `backup/pre-rewrite` is **local-only** and stays that way: it is the way back
  from the identity rewrite, so every commit on it predates that rewrite. Never
  push it, and delete it once the scrub is confirmed good.
- The work landed as one commit (`6cb3f4d`) because `tokens.css`, `index.html` and
  `Settings.tsx` each carried two phases of change, so splitting would have left
  commits that don't build.

### Design source — and the trap

```
~/Desktop/eumae-mockup-wove-branch.html    authoritative · 1909 lines · newer (Oct 5 22:01)
~/Desktop/eumae-v12-mockup.html            older snapshot · 1621 lines · (Oct 5 19:42)
```

- Both files carry identical line numbers for every anchor the code cites
  (`PGF.settings` at 1035 / 1210 / 1436; `pD` at 847 / 1112 / 1197 / 1296 / 1446 /
  1515), so `wove-branch` reads as a superset. **`pageMenu.ts` names
  `wove-branch` explicitly** — treat that one as the reference.
- Both live **outside the repo and are untracked.** So cite the file name *and*
  line number in any comment you write, exactly as the existing code does.
- **The trap, already paid for twice:** these files redefine the same functions
  many times and **only the last definition is live**. `PGF.settings` appears 3×
  and `pD` 6×. The project lost time reading the dead `pD` at line 242 ("Pinned
  project", "Customize") while the live one is at 1515. Before trusting any
  function, `grep -n` for *every* definition and take the last occurrence.
- **The mockup is visual guidance, not law — settled 2026-10-11.** The repo has
  grown past the mockups: chat, voice, auth, threads, uploads and notes are all
  real and shaped by what was learned building them. Do not revert working code
  to match the mockup. Steal only the *style* — colors, type, radius, spacing,
  button shapes, the warm simple feel — and decide layout fresh. Both phone and
  desktop web are first-class: one kit of components that rearranges, not two
  apps. When in doubt, ask "does this look like Eumae?" and move on.

### Environment

- Node 24.x (`engines`), Vite 6, TypeScript 5.8 with `strict` plus
  `noUnusedLocals` / `noUnusedParameters` / `noFallthroughCasesInSwitch` — an
  unused import is a build failure. React 19.
- `npm run build` = `tsc --noEmit && vite build`. Types gate the build.
- `npm run dev` does **not** serve `api/ai.ts`; that needs `vercel dev` or Vercel.
- CI exists (`.github/workflows/ci.yml`): every push to `main` runs typecheck,
  build and most `check:*` scripts. Still no test runner and no ESLint/Prettier.
  The note below is older (pre-CI), kept for history: verification was manual (§5),
  with three exceptions that are real files: `.env.example` names the keys the
  server reads, and three selftests are committed checks that need no key, no
  network and no browser — `check:models:selftest`, `check:voice:selftest` (§5
  check 9, which now covers the voice table too) and `check:chat:selftest` (check
  10).
- Verified good at `6cb3f4d`: 53 modules, 3.54s, `dist/index.html` 1.65 kB,
  CSS 22.95 kB, JS 269.63 kB (82 kB gzipped).
- The build regularly exceeds a 30-second tool timeout in-session: launch it with
  `nohup npm run build > /tmp/eumae-build.log 2>&1 &` and poll the log.

### Git conventions

- Subjects are descriptive prose, not Conventional Commits. Real examples:
  `Shell: web app layout (rail + content), tighten scale, router renders screens into #mn`
  and `Revert desktop docked-sidebar experiment: back to the original 520px column…`.
  Lead with the area, then say what changed.
- Long commit bodies are welcome and were used for the big landing commit.
- History is worth preserving with intent: rewriting the default branch is fine
  when asked, but always say what it will do *before* doing it.
- The remote redirects `eumae` → `Eumae` (capitalisation); harmless.
- Commits use the GitHub **noreply** identity — `Josmany5 <189303011+Josmany5@users.noreply.github.com>`
  — set in this repo's local `.git/config`. A clone on another machine must set it
  again before committing: the repo is public, so never commit from a personal address.
- History was rewritten once, to strip the owner's real email. The details are in the
  note at the end of this file; the short version is that hashes from before that day
  are dead.

---

## 3. What exists today, piece by piece

### Shell — `src/App.tsx` (279), `src/nav.ts` (143)

`App` owns: the active tab, the page stack, rail-collapsed, drawer-open,
settings-open, the toast, the panel (open + view), `refs` (attached items), the
add sheet, `turn`, and the single `<input type="file">`.

`nav.ts` is the app-wide context reached by `useNav()`:
`go/back/depth/goTab/openSettings`, `panelOpen/panelView/togglePanel/openPanel/closePanel`,
`openAdd`, `refs/detach`, `turn/setTurn`, `pickFile`. `PanelView = 'context' |
'activity' | 'studio'`. `Turn = {mode, role, skill, thinking, model}` with the
mockup's opening values in `DEFAULT_TURN`, and `Ref = {label, icon, url?}` — moved
here from `RightPanel` in Phase 3, because the panel is no longer the only reader
of that list: the send path is one too (§3, *the request*), and a prop cannot
reach it.

**Fixed in Phase 4:** `App.tsx:219` — the header's activity button called
`openPanel('context')` while meaning *activity*. It opens the panel's Activity
reading now, and its `aria-label` in `Header.tsx` changed from "Context" to
"Activity" with it, because a label that names the wrong room is its own defect.

### Screens — `src/screens/`

- `ChatScreen.tsx` (93) is the only real one: a local `msgs` array, four greeting
  chips, and `send()` that appends a **user** bubble. There is no assistant reply
  and no backend. It also infers the mode from the prompt text (two regexes,
  mockup line 878): "make/build/create/draft/write me/design" → Build,
  "learn/teach me/explain/how does/what is a" → Learn. An ordinary ask leaves the
  mode alone. Since Phase 3 each message also carries the **request** it was sent
  with — `buildRequest(turn, refs, text)`, from `src/request.ts` — composed after
  the mode moved, so the turn, the attachments and the text are frozen together
  at the moment of sending.
- Console / Studio / Library / Classroom / Guild are real screens now (151 / 401 /
  697 / 385 / 127 lines as of 2026-10-23). `Empty.tsx` is only the shared
  empty-state block. (The note above about `ChatScreen.tsx` is early history;
  it is 973 lines and streams real replies.)
- `index.tsx` holds `SCREENS` and `LABELS` — the only place a tab learns what it
  renders.

### Pages — `src/pages/`

- `PAGES` now has about 30 entries (Tasks, Calendar, Goals, Projects, Notes,
  Flows, Person, Course, Lesson and more; see `src/pages/index.tsx`). It began
  with one: `search`. `pageTitle()` derives the header title.
- The page stack, the desktop back bar and the mobile back button are real and
  working — there is just nothing much to navigate to yet.
- `SearchPage.tsx` (70) searches the app's **genuine** destinations (the six tabs
  + Settings), filters by name, and opens them; it grows for free as tabs and
  pages land. It is the model for what a page looks like.

### The log — `src/log.ts` (78)

One module, one writer. `LOG_AREAS` (the `All` view plus the six tabs, Library
included), `LogEntry` (`{ id, area, text, ts, status }` — the id is the writer's
counter, so a list has a stable key), `logEv(draft)` as the *only* thing that
appends, `logAll()`, and `useLog(area)` over `useSyncExternalStore`. No provider:
the log sits at module scope because its readers are not each other's parents.
`status` is the mockup's dot (CSS 115–116) re-named for what it claims — green
happened, amber waiting, red failed.

Who writes today: a message sent (`ChatScreen`), a file attached or detached
(`App`), a pick in the `+` menu ("Set mode to Build"). Opening a page is
deliberately *not* logged, and that writer was removed rather than patched: the
only page that exists is opened by the shell, so filing it under the current tab
wrote a row about a tab that did nothing (§1.3). It is memory only, and the pane
says that out loud.

### The request — `src/request.ts` (220)

The turn's five settings are written by the `+` menu and read back by the chip.
This file is the other half of that contract: what they *become* when a message is
sent. It is new in Phase 3, and it exists because both ends had already decided
the shape without either one saying it out loud.

- The mockup builds the request at line 1872:
  `{action:"chatStream",data:{systemPrompt:PROMPT+directives(),conversationHistory:hist,message:apiMsg,functionDeclarations:TOOLS}}`.
  So the settings do **not** travel as five fields: `directives()` (1644-1661)
  turns them into a prose block appended to the system prompt — the mode's own
  clause, the role, the skill, and the one thinking line that asks for brevity or
  care (Balanced asks for neither, which is what makes it the default rather than
  a third instruction).
- The server reads `{ action, data }` (ai.ts:178) and, for `chatStream`, exactly
  `systemPrompt / conversationHistory / message / attachments /
  functionDeclarations / model` — and nothing else, *silently*.
- Which is what made writing it down worth doing: `model` is the trap. The chip
  shows `Fast`/`Best`, the server's table (ai.ts:62) is keyed `lite`/`best`, and an
  unrecognised key is not an error there — it is the default. `modelKey` is the
  only place that translation happens, and `Auto` sends no key at all (the mockup
  does the same, 1874): with two entries in the table, Auto and Fast resolve to
  the same model today, so "The router picks" is still a promise and the file
  says so.
- Our two role names must not travel either. The server maps everything that is
  not exactly `user` to `model` (ai.ts:77) — so `historyOf` translates `you` and
  `eumae`, or the person's own sentences come back to the model as Eumae's.
- `BASE_PROMPT` is written fresh instead of copied: the mockup's paragraph (1626)
  names the owner, and this repo carries no real name (§3). Same job, nobody's
  name in it, same admission that the thread cannot yet act inside the app.
- `refsToAttachments` sends only what has bytes — a data URL, which today means a
  photo. A PDF ref is a label and an icon (`App.tsx:96` stops at
  `!file.type.startsWith('image/')`), so it is skipped rather than sent empty; the
  mockup's "What is in this document?" path waits for the file work in Phase 6.
- `buildRequest` snapshots rather than points (`refs` is copied), and
  `ChatScreen.send` then calls `toApiBody` on it and keeps the **body** on the
  message, so a later pick in `+` cannot rewrite how an earlier message was asked.
  That is also why the module is not a dead letter: built-but-uncalled it was
  tree-shaken out of `dist` completely — `grep -c 'CHAT SETTINGS' dist/assets/*.js`
  returned **0** — and with the body built on every send it is in the bundle,
  exercised on the real turn, the real refs and the real thread. Its two
  deliberate absences are visible in that same grep: no `gemini-*` id (the client
  sends a *key*, the server maps it) and no "What is in this document?" (the
  attach-only branch we do not need yet).
- **Wired now.** `ChatScreen.send` builds that body and hands it straight to
  `streamChat` (src/chat.ts), which posts it with the bearer token and reads the
  reply back; what the file is *for* is unchanged, and §5 check 6 still keeps the
  mapping honest. The one thing the body still cannot carry is a tool set: `TOOLS`
  belongs to the harness (the mockup declares exactly one, `generate_image`, at
  1627) and nothing asks for tools yet.

### The sender — `src/chat.ts` (237)

The other end of `src/request.ts`: it posts the body, and reads what comes back.
It is the last piece of the mockup's own AI path to land — the mockup reads the
same stream at 1880 — and with it the app is no longer a chat that cannot chat.

- The wire is the server's, not a choice made here: `chatStream` (ai.ts:290)
  relays Gemini as Server-Sent Events, one `data: {...}` frame per piece, five
  shapes in all — `{ text }`, `{ functionCall }`, `{ grounding }`,
  `{ error: { message } }` and `{ done: true }` (ai.ts:290, 306, 409, 410, 411).
- `takeEvents` and `parseEvent` are pure on purpose, and it is not tidiness: the
  two ways this fails are both silent. A frame can be split across two network
  chunks, so a reader that parses what has arrived parses half a JSON object and
  drops a piece of the answer — hence a frame counts only once the blank line
  after it arrives (CRLF too, because a proxy may rewrite line endings). And
  `{ error }` is not the end of the stream: it arrives *before* `done` and can
  follow real text, so the text received is kept and the sentence is kept beside
  it. Being pure is also what lets §5 check 10 run them with no browser.
- `streamChat` is the only part that touches the network. The token is asked for
  at the moment of sending (`accessToken`, auth.ts:225) rather than remembered,
  because the library refreshes an expiring one in the background — and a reply
  can outlive the token the run started with.
- A refusal is the server's own sentence wherever there is one. The 401 is the one
  case this side knows better ("Sign in to get a reply"), and a 404 names the
  likeliest reason a POST to `/api/ai` came back as a document: no server behind
  this build.
- Four of its five sentences are its own, for failures that never reach the server
  (unreachable, cut short, empty, no server). `UNKNOWN_FAILURE` is the server's own
  `UPSTREAM_ERROR` word for word, and check 10 fails if the two ever drift apart.
- What it deliberately does **not** do: run a tool. A `{ functionCall }` is handed
  back to the caller and shown nowhere, because there is no harness — the mockup
  declares `generate_image` and nothing executes it either. A `{ grounding }` frame
  is carried and not drawn, for the same reason: nothing has asked for search yet.

### The voices — `src/voices.ts` (114)

Six rows: the voice list Settings shows and the name the read-aloud request sends.
It is a data file, and it exists because that pane used to offer four names that
were not voices at all.

- The four were Nova, Alloy, Onyx and Shimmer — OpenAI's names, carried in from the
  mockup's own list (197, 613, 692) into an app whose server speaks to Google.
  `speak` sent no voice at all, so all four rows were one voice wearing four
  labels, and §7 recorded "which voice names Settings offers" as the owner's call.
  The owner's call is the real list, and this file is it.
- The names are Google's: six of the thirty Chirp 3: HD voices its API lists for
  en-US (`cloud.google.com/text-to-speech/docs/chirp3-hd`, read 2026-10-08 — the
  same page the server's own table is checked against). Achernar is first because
  it is the voice the server falls back to, so the row that is ticked is the voice
  a request naming none is read in. §5 check 9 fails if those two ever disagree.
- Each row carries Google's own gender for the voice and one sentence this app
  wrote about **how that voice is to listen to**. Not where the name comes from:
  that is what the rows said until the owner read them (2026-10-08 — the
  descriptions were the thing wrong with the picker, in his words), and a
  mythology note about Achernar tells you nothing about the voice you are choosing
  between. Google publishes a name, a gender and a recording and no words at all,
  so the sentence is this repo's own reading of the six, and Play sample is how to
  check it against your ears. §5 check 9 reads the field by name, so a row that
  goes back to describing a star fails the check rather than the reader.
- **Speed is a setting, not a per-reply control**: 0.75× / 1× / 1.25× / 1.5×, with
  1× the default, as a segmented row above the six voices in the same pane
  (`eumae:voiceSpeed`). It was not a control at all before 2026-10-08: the server
  had parsed and clamped a `rate` since `speak` was written and **no caller ever
  sent one**, so every reply this app has ever read was read at 1.0 while the
  parameter sat there looking implemented. `storedSpeed` is read once, in `speak`,
  before the first piece is asked for (`voice.ts`) — so a change lands on the next
  thing read rather than mid-sentence — and a value that is not one of the four
  becomes the default rather than the nearest step, because a reading rate is not
  something to guess at. §5 check 9 fails if a step leaves the range the server
  clamps to, since the server would silently correct it.
- `voiceById` is the safety net for the old four: anything it does not recognise,
  including a value already stored on someone's device, becomes the default voice
  rather than failing a reply. `storedVoice` reads the setting from where it is set
  (`eumae:voice`, through Settings' `useStored`) so neither caller passes it in.

### The voice — `src/voice.ts` (556)

The mockup's voice is two halves, and this is both of them, because they
interlock: while sound is coming out, the mic neither types nor sends (1756,
1768). It came from the design source rather than from a dependency — no SDK, no
live session, nothing to install. The live voice this project once had an endpoint
for (`mintLiveToken`) is gone: the mockup never had one.

**In — the mic.** The mockup's composer ships the mic as a stub:
`onclick="toast('Voice mode')"` (391). What makes it real is `inject()`
(1831-1833), which finds that stub by its own toast text and swaps the handler for
`micTap` (1786) — so *that injection* is what landed, and our button keeps the
markup's own `aria-label="Mic"` rather than the toast the stub used to say. Then
`startRec` (1763): continuous `SpeechRecognition`, finals accumulated, the interim
text typed into the field as you speak, and half a second of quiet sends
(`SILENCE_MS`, 1774). Its two survivable details are kept: the runaway guard (more
than four restarts inside five seconds is a loop, not a mistake — 1777) and the
denied microphone, which is not a retry (1778). `voiceSend` (1755) empties the
transcript as it sends (1759), so the next sentence does not arrive appended to the
last, and the mic keeps listening afterwards — which is why you can speak twice
without tapping twice.

**The seam, and the bug that was in it** — found by driving the real composer in
headless Chrome with a stand-in recogniser, which is the only way to see it: the
words appeared in the field and the send that should have gone half a second later
never went, with nothing anywhere saying why. `voice.ts` keeps the `VoiceTyping`
the composer hands it for the whole dictation (`let listener`), so every callback
on that object is the one React built on the render that switched the mic on, while
React makes a fresh `send` on every render after that — and none of them can reach
the mic. A `send` reading the composer's *state* therefore read the field as it was
when the mic came on: empty, on a cold mic, for ever. The mockup cannot have this,
because it reads `#cin.value` off the DOM at both ends (1758, 1854), and its
`voiceSend` empties the field as it sends (1759) — so with a `send` that returned
early, the *next* sentence wiped the field instead of adding to it. The composer now
keeps the field in a ref (`field`) that every writer writes and both ends read;
`mic:` in checks/voice.mjs is what holds that shape. The speaker's half had the
same shape of hazard, and both were fixed with it: `unlock` (1668) plays its silence
through the very element the reply comes out of, so it may not run while a piece is
playing — a piece stopped that way never fires `ended`, and a run that never ends
holds the mic's send off (1756) for good; and a piece that fails to decode fires
`error` rather than `ended`, which `speakNext` now answers instead of staying
"speaking" for ever. `speakNext` also does what the mockup does beside `SPEAKING`:
clears the pending silence timer and the transcript (1679), so a send already
counting down cannot be spent on a muzzled mic.

Checked both ways round in the built app, which is the only reason the first
claim above is a fact rather than a reading of the code: with the bug in place the
run recorded `sent: []` with `"make me a poster"` still in the field, and with the
fix `sent: [{ text: "make me a poster", byVoice: true }]` with the field empty —
while the keyboard's own send worked in both runs, which is why the mic looked
broken rather than the composer.

**Out — read aloud.** `chunks` (1670) cuts text into sentence-sized pieces and
drops code fences; `speakNext` (1677) asks for one piece at a time and chains
them, so the first words arrive after one small synthesis rather than after the
whole reply; `wxSpeak` (1689) is the toggle that stops it. One audio element is
reused (1669), and `silence` — for `unlock` (1668) — is a WAV built in code, where
the mockup inlines about 1.4kB of base64 MP3 for the same job: Safari will not
start a sound that no gesture began, and the server's answer arrives long after
the tap did.

**And the voice travels.** The mockup posts `{ text }` and nothing else (1681),
which is why its four labels made no audible difference to what anyone heard. This
sends the name Google answers to (`voices.ts`), fixed when the run starts so that
changing the setting mid-reply changes the next sentence and not the one being
said — and Settings' Play sample names the row being pressed rather than the row
that is ticked.

**What it does not decide.** `VoiceTyping` is handed over at the tap, so this
module reads no React state and the composer reads no speech API. The speech API's
types are declared in the file itself — TypeScript's DOM lib still does not carry
`SpeechRecognition` — and neither half touches `window` or `document` at import
time, because a server render imports this module (§5).

**The honest part.** `speak` sits behind the same lock as chat (ai.ts:158), and
`src/auth.ts` is where its token comes from (§3, "Signing in") — so on a
deployment with no sign-in configured, or signed out, that request is still a 401.
Where the mockup falls back to the browser's voice silently (1685), this says one
short sentence first — "Signed out — reading with the browser voice" — and then
reads it in the browser's voice. Settings → Voice's **Play sample** (the mockup's
own button, 613 and 692, which only toasts "Playing sample…" there) plays the voice
that is ticked, and a reply in the thread carries the mockup's own row under it
(`rowA`, 1642 / `rowU`, 1643 — **Copy + Read aloud** under a reply, **Copy + Edit**
under your own message; Copy and Edit landed 2026-10-08, and the receipt for a
copy is wove's own: the icon becomes a green tick for 1500ms and nothing is said,
because a toast over the text you just copied is in the way of the thing you
copied it for. Edit's box is the composer's field where the bubble was: `resize:none`,
grown from `scrollHeight` up to the same 160px, as wide as a bubble may be in the
thread — which the column underneath has to be told, since a percentage of a
shrink-to-fit column is 85% of nothing — with Enter sending it and Shift+Enter
breaking the line).

`npm run check:voice` runs the pure parts — the two functions, and the table of
voices itself (§5 check 9). One thing is deliberately left open, in §7: the lock,
which nothing on this machine can test.

### Signing in — `src/components/SignIn.tsx` (107) + `src/auth.ts` (310) + the gate in `App.tsx`

**The door, since 2026-12-16 (`5d96be7`).** There are no guests any more. `App.tsx`
is two components: `App` reads `useAuth()` and renders `<SignIn account={…} />`
for every status but `signed-in`, and `Shell` is everything else — boot, the
stores, `startSync`, every screen — so a signed-out visitor mounts none of it. A
guest session left behind by an older build is signed out rather than believed
(`isGuest` treats `is_anonymous === true` or a missing email as a guest; `evictGuest`
clears it, and `accessToken` refuses it and settles as signed out). `api/ai.ts`'s
`verifyCaller` refuses an anonymous user or one with no email with the same 401 it
sends to no token at all. Settings → Security is the who-is-signed-in card and Sign
out; the form moved out of the pane and onto the door.

The history, because it explains the shape: this was the last pane that was still
pretending, and the thing the server had been waiting for since the AI layer
landed: `api/ai.ts:158` — "every action requires a signed-in caller" — with no way
to become one. **There is no design source for this screen**, and that is written
into the file rather than worked around: the mockup has no sign-in anywhere, and
its Security page invents a password, a passkey and two active sessions (1039).
Its Account group has exactly two rows, and this added no third — the pane *was*
the screen while the form lived there, and §5 check 1's numbers (22 rows ↔ 23
titles ↔ 23 panes) still hold: the Security pane kept its row and its title when
the form left it.

- **Supabase, because the check is already Supabase's.** The server reads
  `Authorization: Bearer <token>` and calls `supabase.auth.getUser(token)`
  (ai.ts:39-45). The browser's half is the same library — and it was already a
  dependency, for the function.
- **The variables are `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`**: the same
  project as the server's pair, named again because Vite inlines anything with that
  prefix. The anon key is *designed* to be published, and row-level security is
  what protects the data. `.env.example` names six variables now — the four
  server-side ones plus these two, which it had promised to add once browser code
  read them.
- **The library is fetched, not imported** (228kB of it). A static import put the
  app's bundle at 510kB in one file and Vite began warning about the chunk; on a
  dynamic import the app's own chunk is 284kB and the library arrives when a token
  is first asked for or when this screen mounts.
- **A session is not an `eumae:` key.** The library keeps it under its own name, so
  Export skips it — which is why Delete everything now signs out explicitly.
  "Everything" has to mean everything.
- **`unconfigured` is a state, not an error.** A build made without those two
  variables cannot sign anyone in, so the door screen says exactly that rather than
  showing a form that can only fail.
- **Supabase's own sentences are passed through** — "Invalid login credentials",
  "Email not confirmed" — because they are addressed to the person typing, which is
  the opposite of why Google's error body never reaches a reply (ai.ts:4-11). One
  exception: a network failure is not a wrong password, so "Failed to fetch" became
  "Could not reach the sign-in service. Check the connection and try again." Both
  the rule and the exception were checked in a browser rather than assumed.

Where it is wired: both account cards show the address Supabase holds (the
`ACCOUNT` constant covers only the moment a session exists without an email, and a
real name or address never goes into this public file); the rail's foot and the
phone list now carry only "Sign out", because nobody reaches Settings without a
session (`SignIn.tsx` is what a signed-out person sees instead); and `src/voice.ts`
asks for the token on every read-aloud request, which is what makes the cloud voice
audible to a signed-in person.

### Settings — `src/components/settings/Settings.tsx` (844)

An overlay (`open` / `onClose` / `notify` props): a rail of rows in five groups
(Eumae, App, Account, Data, Support), 22 rows → 23 titles → 23 panes. The extra
title is `main`, the mobile root list (account card plus the same rows), which no
rail row points at because on desktop the rail sits beside the pane. The titles
map is at line 19. The Logs areas are not kept here — `LOG_AREAS` lives in
`src/log.ts` (see the log subsection above), which is the point of it.

It also owns storage: `useStored` (line 56), `exportData` (writes one JSON file of
every `eumae:` key) and `wipeData` (deletes them). Keys in use: `mems`, `grants`,
`autos`, `theme`, `voice`, `notif`, `skill-websearch`, `personalization`, `a11y`.

Added in the phase just landed: **language, accessibility, billing, security,
logs, legal, about** — that phase also gave export its own pane, which was folded
back into Data controls afterwards (§4.11).

What is real versus named-out-loud-gap:

| Pane | Behaviour |
| --- | --- |
| Appearance, Voice, Notifications, Language, Accessibility, Personalization | genuinely write state; Voice also carries a **Play sample** that really speaks, through the voice layer (§3) |
| Billing | "No charge today"; Model spend lives in Usage, shown never blocking |
| Security | who is signed in and Sign out; the sign-in form is the door screen (`src/components/SignIn.tsx`), not this pane |
| Data controls | really downloads the JSON as one file (Export my data); Restore notifies "arrives in a later stage"; Delete everything wipes and reloads |
| **Logs** | real: the seven `LOG_AREAS` pills filter `src/log.ts`, newest first. Each row is a status dot, the sentence, then `area · time`. Empty until something happens, and the pane says so in its own words |
| Legal | three rows, each notifying "publishes with the first release" |
| About | Version / Stage / Your data |

**Personal data:** the two account cards (desktop rail, phone) render an `ACCOUNT`
constant at the top of the file — a placeholder, because there are no accounts yet,
and the avatar is derived from `ACCOUNT.name` so the two cards cannot drift. The
owner's real name and email used to be hardcoded here; they were removed once the
repo turned out to be **public** and the app deployed. Never write a real name or
address into this file again.

### Right panel — now `src/components/shell/Office.tsx` (810)

**Current (locked Oct 18):** `RightPanel.tsx` was replaced by `Office.tsx`. Every
page's office has the same shape: Eumae, the page's own tab, the Desk (the only
source of suggestions) and the Logbook (Activity · Memory · Permissions). Chat's
office is Context · Sandbox · Desk · Logbook. The history below describes the
old RightPanel and is kept for context only.

One panel, three readings — Context / Activity / Studio — behind a `TABS` row in
`.pHead`, a body per reading, a corner `.pHandle` button when closed and a
`.pscrim` when open. `refs` and `detach` come from `useNav()` as of Phase 3 (they
were props): this panel is one of two readers of that list, and the other one is
the send path, which no prop can reach.

- **Context** lists real `refs` (from the paperclip) and then a **static**
  "Always in context" list (Your projects / Today & this week / Recent
  conversations) — that second list is furniture, not data, and should be driven
  or labelled.
- **Activity** is the log's second reader: `useLog()` with no area, so these are
  the same rows Settings → Logs filters by pill, drawn with the same `.hi`/`.dt`
  classes, because two drawings of one log is how the two drift. The header's
  clock button opens the panel straight onto it.
- **Studio** is one honest empty ("Nothing built yet") rather than two. It absorbed
  the old Code and Preview readings, which held two versions of nothing with no
  artifact between them; the single reading now names the sandbox Studio produces
  into.

Phase 4 rebuilt this file — the readings changed, the pill row survived.

### The rest of the shell

- `Composer.tsx` (183): the chip row — **one pill per setting that is not at its
  default** (Phase 5; mode is always there), every pill read-only and opening the
  `+` window — then `+` (openAdd), the auto-growing textarea, the paperclip
  (`pickFile`), **the mic (live — voice typing; §3, "The voice")**, send. A lone `/`
  opens the window (mockup line 1278). Enter sends, Shift+Enter newlines. The mic
  writes into the field as you speak and sends after half a second of quiet, which
  is why the field's own value is mirrored in a ref the voice layer can read — a
  speech event is not a render.
- `AddSheet.tsx` (322): the composer's `+` **window** — the five sections that
  decide *how* Eumae answers (Mode, Role, Skill, Thinking, Model) and nothing else
  since Phase 5 (§4.13). A phone gets a full sheet listing them, each row carrying
  its live value; a desktop gets a scrim + modal built from Settings' own skeleton,
  whose rail *is* that list. Picking closes the window.
  `ROLES = ['Default','Coach','Teacher','Sparring partner']` are the mockup's
  ROLEDEF; user-created roles arrive with Studio. It replaced the bottom sheet of
  five stacked sections, and `Sheet.tsx` with it — that window was its only user.
- `Sidebar.tsx` (89): Search, the six tabs, `PAGE_MENU[active]`, Settings at the
  foot. Collapsing is CSS-only.
- `Header.tsx` (37), `TabBar.tsx` (33, also exports `TABS`), `Drawer.tsx` (65),
  `Toast.tsx` (16), `icons.tsx` (73 — six icons came in Phase 1: globe, acc, bill,
  shield, arch, law).
- `useMedia.ts` (21): the `(min-width:900px)` hook, read by Settings and by the `+`
  window so the two overlays cannot disagree about which shape they are in.

### Server — `api/ai.ts` (581)

One default-exported handler: `OPTIONS` → CORS preflight, anything but `POST` →
rejected, and the caller is authenticated (Supabase URL + anon key) *before*
`GEMINI_API_KEY` / `GOOGLE_CLOUD_TTS_KEY` are read. **Since 2026-12-16 a guest is
refused here too:** `verifyCaller` (now in `api/_caller.ts` since /api/usage
needs the same door) returns `null` for `is_anonymous === true` or a
user with no email, and the endpoint answers its existing **401** (`Sign in
required`) before any key is read (see §3, "Signing in"). **The same day the
meter replaced the in-memory limiter:** after the door, `monthSpend` (service
key, `ai_usage_month_cost`) is read — a failed read is a 503, spent ≥ $2 is a
429 `usage_exhausted` with a refill date — and each action records one row
after it succeeds (`recordUsage`, `api/_usage.ts`); `chatStream` now keeps the
last chunk's `usageMetadata`, and `generateImage` reads its
`candidatesTokensDetails` for image vs text tokens. History, kept for
context: when the lock first landed the UI called one action, `speak`, and there
was no sign-in screen, so every request came back 401.

- **No live voice.** A `mintLiveToken` action used to sit here, minting a Gemini
  Live session token. Nothing called it and the design source never had one — its
  voice is voice *typing* in and cloud TTS out — so it was deleted instead of
  dressed up: an endpoint no screen can reach is surface nobody is watching, and
  its failure was the one branch that could not be made honest on its own terms
  (it threw the provider's own text at a 500).

- **A failure answers as a failure.** Five endings used to fail and still answer
  `200` as though they had not — `speak` with no TTS key, a TTS reply carrying no
  audio, a refused TTS request, a refused `chat`, and a stream cut off
  mid-sentence. They are 501/502 with one sentence each (`UPSTREAM_ERROR`,
  `EMPTY_REPLY`, `SPEAK_FAILED` at the top of the file) and **never the provider's
  own words**: Google's error body names endpoints and request ids and is written
  for whoever holds the key, so it goes to the function log and not into the
  reply. A stream that opened and then failed says so *inside* the stream, as an
  `error` event ahead of `done` — a reply that stops mid-sentence must not read as
  a reply that finished.
- **CORS answers own origins only.** `*` beside `Allow-Credentials: true` is
  contradictory and browsers reject the pair outright, and the old header list
  never named `Authorization` — the one header this endpoint exists to receive, so
  cross-origin sign-in could not have worked. An origin is answered when it is
  this host or localhost, with `Vary: Origin`, and the list is
  `Authorization, Content-Type`.
- **The three model IDs are ones Google actually serves**, which they were not:
  `best` was `gemini-2.5-flash`, a model Google limits to accounts that used it
  while it was current, so `Best` would have failed for a new deployment while
  `Auto` and `Fast` worked. `npm run check:models` is what keeps this from
  recurring (§5.8); the table's own comment carries the dates.
- `vercel.json` gives the function `maxDuration: 60`: a stream still being written
  is not a slow request to be cut off.

### Styles — `src/styles/tokens.css`

Design tokens plus every component's styles in one file, class-named per component
(`.sb*`, `.cmp*`, `.p*`, `.ftabs`, `.sg`, …). No CSS-in-JS, no framework.
`html[data-motion="reduce"]` flattens transitions (Accessibility).

---

## 4. Locked decisions (with the reason — don't relitigate without cause)

1. **Library is a log area.** `LOG_AREAS` lives in `src/log.ts`, in tab-bar order,
   with `Library` in it — the mockup's own filter row (line 1434) left that one
   out. Filing and publishing events log to `Library`, which is what makes it the
   most audit-worthy of the six. Settings imports the list instead of keeping a
   copy: a second copy is how a filter starts silently dropping rows.
2. **One activity log, one writer.** `src/log.ts` exists: `logEv({ area, text })` is
   the *only* thing that writes an entry, and it stamps the time and owns the id,
   so no component can invent either. Readers use `useLog(area)`. Two are wired:
   Settings → Logs (filtered by pill) and the panel's Activity reading (the whole
   list, Phase 4). Console's Activity card reads that same list when Console is
   built. Neither gap was faked in the meantime — no component invents its own log.
3. **Two doors, two jobs** (a bug forced this rule): `+` sets the chat up
   (Mode/Role/Skill/Thinking/Model + Context) and never attaches; the paperclip
   attaches a photo or PDF into this message. The composer's third door, `ctx`,
   was retired to match the mockup's row, so what's attached is read back in the
   panel — which the rail header and the phone header open. Attaching must not
   open the panel: that was the bug when two controls shared one room.
   **Amended 2026-10-06, landed in Phase 5 (§4.13):** the Context half of `+` is
   retired — attaching is the paperclip's job (and the rail's "Attach an item" row,
   which opens the same input), and a project scope has a door of its own again
   (§4.7) — so this now reads "`+` sets how Eumae answers" and nothing else.
4. **One file input.** `App.tsx` renders the only `<input type="file">` and
   `pickFile()` in the nav context opens it. Never add a second picker.
5. **Theme lives in the `eumae:` namespace and boots pre-paint.** `main.tsx` has no
   `initTheme` any more; the inline script in `index.html` is the only reader and
   Settings the only writer, through `useStored('theme', …)`. Accepted
   consequence: "Delete everything" clears the theme, so a reload falls back to
   the OS preference.
6. **Honest empties over plausible fakes.** §1 rule 3. The pattern is already in
   the code in a dozen places — keep adding to it, don't break it.
7. **`PAGE_MENU` comes from the last `pD`.** "Scope to a project" was dropped
   deliberately (it only ever called `goPage('projects')` and scoped nothing);
   Console's menu is "Full pages"; "New chat" is chat-scoped, not global; the
   Events row was added on purpose.
   **Amended 2026-10-06, landed in Phase 5:** that reason expired under §4.13 —
   the row was dropped *because* the `+` menu held it, and `+` lost it — so the
   rail's Context group is `Attach an item · Scope to a project` again. Until a
   project is real the second row still scopes nothing and toasts like the other
   ~40 unbuilt rows, because a labelled row beats no door.
8. **About and Legal are real pages.** The mockup left About as a
   `toast('Eumae 0.8')`; the rail row exists, so it opens a page.
9. **Mode is inferred from the prompt** (two regexes in `ChatScreen.send`) until a
   router exists — the mockup does the same at line 878, and the chip has to keep
   up with what the mode actually is.
10. **Onboarding/`+` choices are made, not stored per-chat.** `turn` is one piece
    of state in the nav context: the `+` window is its only writer, and the chip
    row and the panel's Context reading both read it back, so the ends cannot
    disagree (§4.13 — this is the "one writer each" rule in miniature).
11. **Data controls is the one data room** (merged after Phase 1). The mockup's
    Account row "Export and backup" and its Data row "Data controls" both call
    `goPage('sDat')` — one pane behind two doors
    (`eumae-mockup-wove-branch.html:1436`, the live settings list; the pane it
    lands on is `pgSDat` at 696). This codebase keeps one door: the second rail row
    is gone, and the backup card that used to sit behind it lives in Data controls
    beside the export action it described. Putting the alias back is §9's
    double-writer bug, in the rail.
12. **The request shape is written down once, and a model label is not a model
    key.** `src/request.ts` owns what a sent message becomes, because two facts
    had been settled by two different ends without either saying so: the settings
    travel as *prose* inside `systemPrompt` (`directives()`, mockup 1644-1661,
    composed at 1872) rather than as five fields; and the chip's `Fast`/`Best` are
    not the server's keys (`lite`/`best`, `api/ai.ts:62`) — an unrecognised key
    there is not an error but a silent fallback to the default, so sending our
    labels would quietly hand you a different model than the one you picked.
    `Auto` sends no key at all. §5 check 6 scans the server for its own table and
    its own read list, so the two ends cannot drift apart unnoticed. `Ref` moved
    into `nav.ts` in the same phase, because `refs` gained a reader — the send
    path — that props cannot reach; the panel reads it from `useNav()` now.
13. **Behavior vs focus — one writer each** (the owner's split, 2026-10-06).
    `+` sets *how* Eumae answers (Mode/Role/Skill/Thinking/Model) and is the only
    writer of those five; the panel's Context reading holds *what Eumae is looking
    at* (attachments, a project scope, what is always in context) and is the only
    writer of those. (Where a scope is *chosen* is the rail row §4.7 revived; it is
    inert until a project screen exists, and it must not become a second writer.)
    The chip and the panel both **read** the five back — the chip as the glance, the
    panel in full — and neither writes them. This is §1 rule 2 at the feature level,
    and it is why the ask that sounded contradictory is not:
    everything the picker sets shows as chips *and* in the panel, while the panel's
    attach controls leave the picker entirely. It **amended §4.3** (the `+` menu's
    Context half is retired) and **revived the rail row §4.7 dropped** — both in
    Phase 5, which is where the five became one window with a rail, the chip row
    grew past mode · role · skill, and the panel gained its read-only block. The
    same axis is what the log's facets will name — you × Eumae, thinking × doing —
    so both ends of a turn can say who acted instead of assuming it. Full queue,
    with what is still open on each, in `IDEAS.md`.
14. **No global store — `EumaeState` will not be filled (2026-10-11).** `src/store/store.tsx`
    is 23 lines holding nothing and nothing reads it (`useStore` has zero callers;
    only `main.tsx` wraps the app in it). The real shared state already lives where
    it belongs: `nav.ts` for UI state, `threads.ts` / `notes.ts` / `uploads.ts` for
    data, `log.ts` for activity, Supabase for truth later. Filling the store would
    create two places holding the same thing — the double-reader bug in §9. Delete
    the file + its wrapper when convenient (30 seconds + build check); do not wait
    for a reason. The `Actor` / `SavedItem` shape survives as database columns
    (`owner_id`, timestamps, history), not as this box.
15. **Attachments are pointers, not copies (2026-10-11).** A sent message must never
    carry base64: it is saved with the thread and one photo-heavy chat fills the ~5MB
    `localStorage` quota, after which `save()` silently keeps going in memory and chats
    stop sticking. Save the bytes once (IndexedDB now, Supabase Storage later), save
    only the upload id in the message, look the bytes up at send-time and preview-time.
    Shrink to ~1600px max + a thumbnail for lists. This is a correctness rule, not style.
16. **Supabase is truth, the browser is cache (2026-10-11).** Today chats, notes, uploads,
    settings and the log live in five places that never talk, and sign-in unlocks the AI
    without saving anything. The end state: Supabase tables own chats / notes / files /
    memory / log, the browser keeps a fast offline copy, one Export backs up everything,
    Delete everything means everything. Build toward it one table at a time; do not add
    a sixth local key without a migration plan.
18. **Vercel env is landed (2026-10-11).** All six vars are set in Vercel: `GEMINI_API_KEY`
    + `GOOGLE_CLOUD_TTS_KEY` (server-only), `SUPABASE_URL` + `SUPABASE_ANON_KEY` (server
    check), `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` (public browser keys by design).
    Cloud chat + voice + sign-in work on `eumae.vercel.app`. A 401 on Play Sample is auth
    (no session), not keys.

19. **The translator is AI, not code — and training trains the layer, not the
  weights (2026-10-13).** Every API call is a fresh brain, so understand-before-act
  is two calls in a chain: Call 1 (small/fast/cheap, ~80 JSON tokens, 2s timeout,
  heuristic fallback so it can never block) parses each message into
  `{intent, focus, mode, action, targets, ambiguity, rewritten}`; Call 2
  (big/smart) acts on the rewritten request. One parse per turn, never chained
  translators. Corrections (`{raw, translator said, you meant}`) are the eval
  set that improves prompts, heuristics, and the future classifier. Memory loads
  by policy, not by dump: the ID card (~60–100 cached tokens) every turn, top
  3–5 focus-relevant hits per turn, full sweep per session/briefing, mission
  briefs for background jobs. Raw files every turn is banned — it dilutes
  attention and busts the cache. `IDEAS.md` I31–I32.

---

## 5. How to verify (do it this way)

**Primary gate:** `npm run build` — types, then bundle. Green looks like
101 modules transformed and **two** JS files: `dist/assets/index-*.js` (the app,
~284kB) plus a second `index-*.js` (~228kB) that is `@supabase/supabase-js`,
fetched on demand by `src/auth.ts` rather than loaded with the app. Seeing one JS
file means the lazy import was turned back into a static one, and the app's own
chunk is about 510kB again with Vite warning about it.
Background it (`nohup … &`) and poll; it often exceeds a 30-second tool timeout.

Checks 1-3 were used for the phase that landed before Phase 2, and checks 4-9 for
the work since. Checks 1-7 were hand-run scratch scripts and are **gone** — for
those this is the recipe to rebuild them, and the strongest argument for a test
suite. Checks 8 and 9 are the exceptions: they were worth keeping, so they are in
the repo, under `checks/`.

1. **Rail ↔ title ↔ pane integrity.** 22 rail rows ↔ 22 of the 23 titles in the
   titles map ↔ 23 `view === '…'` panes (the extra title and pane are `main`).
   Express as a unit test over the row data plus a source scan; it is the check
   that would have caught a drift the moment it happened.
2. **Theme boot, nine cases**, run against the **built** `dist/index.html`:
   `eumae:theme` = `"light"` / `"dark"`, a bare unquoted `light` (pre-JSON values),
   `null`, garbage, a value containing a `"`, and no OS preference at all —
   asserting `document.documentElement.dataset.theme` each time. Rationale: the
   boot script is the only thing that runs before React, so it needs its own tests
   and its own test *method*.
3. **SSR render check.** `renderToStaticMarkup` from `react-dom/server` over the
   settings overlay to assert the boot value reaches the Appearance row with no
   browser involved. `useLog` passes `logAll` as its server snapshot so this keeps
   working now that the Logs pane reads the log.
4. **One log writer** (added in Phase 2). `grep -rn 'logEv(' src` should show the
   definition plus one call site per event and nothing else, and `entries =`
   should appear only inside `src/log.ts`. Same shape as check 1: a source scan for
   the rule this codebase keeps re-learning (§9).
5. **The panel's three readings** (added in Phase 4). Render `RightPanel` through
   `renderToStaticMarkup` once per reading and assert: the three tabs, `Activity`
   selected, the activity rows newest-first carrying their dot and `area · time`,
   Studio's empty state naming the sandbox, and Context still listing real refs.
   Run it twice — with rows and with an empty log, because the empty branch is the
   one a fresh session hits. Since Phase 3 `refs` and `detach` arrive through
   `NavContext`, not props, so wrap the render in `NavContext.Provider` with a
   stand-in `Nav` (refs, a no-op `detach`, `DEFAULT_TURN`) — otherwise you render
   the default context, where the list is always empty and the check quietly
   proves nothing. `useLog` passes `logAll` as its server snapshot, so
   this needs no browser. Bundle the scratch file with the repo's own esbuild
   (`node_modules/.bin/esbuild … --bundle --platform=node --jsx=automatic`) and
   `node` the output; `tsx` is not a dependency.
6. **The request's shape** (added in Phase 3). `src/request.ts` imports only
   types, so it bundles by itself and needs no DOM:
   `./node_modules/.bin/esbuild src/request.ts --bundle --format=esm --outfile=/tmp/req.mjs`,
   then `node` a scratch `.mjs` importing `/tmp/req.mjs`. 45 assertions ran; the
   two that matter most are source scans of `api/ai.ts` **itself**, which is what
   stops them passing vacuously — every key `modelKey` can produce must appear in
   the server's `MODEL_IDS` literal, and every key `toApiBody` can emit must
   appear in the server's `chatStream` read list (extract it by slicing from
   `action === 'chatStream'` to `action === 'speak'` and collecting the
   destructuring on the left of `= data as {`, plus `model`). The rest pin: the
   mockup's wording (three mode clauses, the `CHAT SETTINGS` header, the always-on
   visual line, Balanced adding nothing, `role: ''` adding no Role line, a set role
   or skill adding one), `you`/`eumae` → `user`/`model`, the 24-turn window and its
   ordering, omit-don't-null for `model` / `attachments` / `functionDeclarations`,
   `Auto` sending no key while `Fast`/`Best` send `lite`/`best`, a data-URL ref
   becoming `{mimeType,data}` while a url-less PDF ref is skipped, `buildRequest`
   copying `refs` instead of referencing them, and `BASE_PROMPT` carrying no real
   name. One thing it proves cheaply *because* `ChatScreen.send` calls
   `toApiBody`: `grep -c 'CHAT SETTINGS' dist/assets/*.js` is at least 1. It was
   **0** while the module existed but was uncalled — tree-shaking, not a bug — so
   that grep is also the fastest way to notice the module has gone unreachable
   again.
7. **The turn window and the chip row** (added in Phase 5). Bundle a scratch TSX
   with `./node_modules/.bin/esbuild <file> --bundle --platform=node --jsx=automatic
   --outfile=/tmp/x.cjs` (`--format=esm` fails: `react-dom/server` is CJS and its
   `require('util')` has no ESM shim), stub `window.matchMedia` to answer for the
   width you are testing, and render `AddSheet`, `Composer` and `RightPanel`
   through `renderToStaticMarkup` inside a `NavContext.Provider` with a stand-in
   `Nav`. 28 assertions ran, 0 failures. It pins: the desktop window renders
   Settings' own skeleton (`.stabs` + a pane) with five rail rows carrying
   Ask / Default / Balanced / Auto and opens on Mode; the phone window renders the
   list of five instead, with no rail, and keeps its title and tip; no row attaches
   or scopes any more; the chip row is one pill at the defaults and four when four
   are set, with Thinking and Model appearing for the first time; and the panel's
   Context reading carries five `.kv` lines and a block with no `<button>` in it —
   read-only — plus an empty state that names the paperclip rather than `+`. One
   assertion earned its keep: the first run failed on "opens on Mode", a real
   one-frame empty pane on desktop, fixed by seeding the view state from the width
   instead of from `'main'`. Then the built output, as a second opinion:
   `grep -c` in `dist/assets/index-*.js` finds `addWin`, `How Eumae answers` and
   `Scope to a project` once each and `Attach a file` zero times, and the CSS file
   carries `.addWin` with no `.shGroup`/`.sheetBody` left.

8. **The models are served** (added with the AI layer). One of the two that live in
   the repo, and the cheapest to run: `checks/models.mjs` reads every
   quoted `gemini-*` ID out of `api/ai.ts` (plus any `models/<id>:generateContent`
   URL), asks Google which of them it serves for `generateContent`, and exits **1**
   if any ID cannot answer, **2** if there is no key to ask with, **0** if all are
   served. `npm run check:models` needs `GEMINI_API_KEY` — either
   `vercel env pull .env.local && set -a && . ./.env.local && set +a` first, or
   export it (the keys live in Vercel; nothing local has them). Without it the run
   still prints the three IDs it *would* have asked about, which is the useful
   half. `npm run check:models:selftest` needs nothing at all: eleven cases over the
   two pure parts (`idsIn`, `judge`), including the ones that would have caught the
   real defects — an ID surviving only in a comment, a hard-coded literal beside
   the table, and an ID that is listed but not for `generateContent`. Two of the
   eleven are about `Auto` rather than about an ID: which entry it names, and that
   **both** chat branches fall back to that entry, read straight off the source —
   because the entry can be right while the request that names no model still
   lands somewhere else, and the symptom is a first message that never answers.
   Run it when a model is added and after any Google retirement notice; none of
   the other eight checks covers this, and its failure mode is a reply that never
   arrives.

9. **The voice's pure parts** (added with the voice layer; the table added with the
   wire). Committed, needs nothing: `npm run check:voice` lifts `chunks` and
   `silence` out of `src/voice.ts` by name, transpiles them with the project's own
   esbuild, and calls them — which is only possible because neither touches
   `window` or `document`, and this check is now what keeps that true. Nine
   verdicts: a short paragraph stays one piece, empty is still one piece, a code
   fence is never read aloud, a long reply splits within the limit **read out of
   the source** (the verdict is named with the number it found), and the silence is
   a real WAV — RIFF/WAVE, PCM, mono, 8-bit, 8000 Hz, sizes that agree, a payload at
   128. Then twelve more over `src/voices.ts`, which is *run* rather than read (its
   whole file transpiles: a table and four small functions): six rows, each id the
   name Google answers to, every name on Google's own en-US list and carrying
   Google's gender for it (the list is in the check, with the page and the date),
   the default the same voice `api/ai.ts` falls back to **read out of the server**,
   an old name like `Nova` landing on the default rather than failing, the speaker
   sending the name it speaks in, and the Settings pane drawn from the table rather
   than from the mockup's four names. Four of the twelve are the speed, added with
   it: the four steps with 1× the default and **every step inside the range the
   server clamps to** (that range read out of `api/ai.ts`, not written here),
   `storedSpeed` handing back one of those steps and not a raw number, the pane
   drawing the steps from the table, and the rate settled in `speak` and sent on the
   request — the last one is the whole defect, since the server had always taken a
   `rate` that nothing ever sent. Four more over the seam between the composer
   and the mic, which is where the mic actually went silent: the send takes its text
   off the field rather than off the render it was built on, the field the mic reads
   is the one every writer writes, the silence is never played over a piece that is
   playing, and a piece that cannot be played still advances the run. Exit **1** if
   any verdict fails, **0** if all hold. `npm run check:voice:selftest` is the part
   that makes it worth having: twenty-five cases, twenty-four of them deliberate
   breaks text-substituted into the real files (the limit raised, fences no longer
   dropped, RIFF misspelled, the rate moved to 44.1kHz, the declared depth changed,
   the payload made non-silent, the function renamed, the limit line deleted, a row
   renamed to a voice Google does not have, a gender flipped, the server's default
   moved, the voice dropped from the speak request, the pane put back to the four
   names, a speed step pushed past the server's ceiling, the speed fallback made a
   number that is not a step, the speed row dropped from the pane, the `rate` line
   deleted from the speak request, the table made unreadable, the mic's send put
   back to reading the render,
   the mic handed a read of the render, the speaker allowed to play over itself, and
   the failed piece left un-answered) and one comment-only change that must **not**
   raise an alarm.
   Neither script is wired into `build`: the build is what a deploy runs, and a
   voice regression should not be able to stop a deploy that has nothing to do with
   voice.

10. **The sender's two pure functions** (added with the wire). `npm run check:chat`
    does for `src/chat.ts` what check 9 does for the voice: `takeEvents` and
    `parseEvent` are lifted by name, transpiled and called, because the ways the SSE
    reader fails are all silent — and this check is what keeps them testable without
    a browser or a network. Fifteen verdicts: two frames in one chunk, a frame with
    no blank line after it not yet being a frame, CRLF counting, pieces coming back
    as one reply, a frame split across three chunks read once and whole, a
    keep-alive and an unknown frame skipped rather than thrown on, the tail frame
    with no blank line read anyway, the server's failure sentence passed through in
    both its spellings, a nameless failure still saying something, an error after
    real text **not** throwing that text away, a tool request carried with its
    arguments, a grounded answer saying so, junk (`data: {oops`, `data: [1,2]`,
    `: ping`, `data: `) ignored rather than thrown — and the cross-file one: **every
    frame it parses is one `api/ai.ts` writes**, matched out of the server's own
    `res.write` lines. Exit **1** if any verdict fails, **0** if all hold.
    `npm run check:chat:selftest` runs nine cases, eight of them breaks (a frame
    read before its blank line arrives, one spelling of a failure dropped, the two
    ends' sentence for a nameless failure drifted apart, a tool request's arguments
    dropped, grounding dropped, the function renamed, the sentence const deleted)
    plus a comment-only change that must not raise an alarm. Run it when the frame
    shapes change, or when `api/ai.ts` learns a sixth one.

11. **The door** (added 2026-12-16, with the guest removal). `npm run check:door`
    reads the four places the no-guest rule lives — `src/auth.ts`, the gate in
    `App.tsx`, `api/ai.ts` and Settings' Security pane — with comments stripped
    first, and then *runs* the real `src/auth.ts`: the file is bundled with the
    project's own esbuild against stubs for `react` and `@supabase/supabase-js`, so
    the state machine itself is what answers and no network is touched. Twenty-nine
    verdicts: no anonymous sign-in in the source and no guest API left in auth; the
    server refusing an anonymous or email-less token with its 401; the gate rendering
    only `SignIn` below `signed-in` and `Shell` behind it; Settings holding no guest
    affordance and still signing out; and, through the real state machine —
    `unconfigured` saying so, `checking` at the start, no session settling as signed
    out with no token, a leftover guest session evicted, a stored real session
    signing in and handing its token over, a guest token and an emailless user
    refused and signed out, an auth callback with a guest settling as signed out and
    with a real user as signed in, the three ways in (`signIn`, `createAccount` with
    and without a confirmation to wait for, `emailLink`'s origin) each answering
    `null` or one sentence, and sign-out ending signed out. Exit **1** if any verdict
    fails, **0** if all hold. Run it after any change to who may open Eumae.

12. **The usage meter** (added 2026-12-16, with `supabase/002_usage.sql`). `npm
    run check:usage` — 49 verdicts, no key, no network. Source side: the in-memory
    limiter is gone from `api/ai.ts`, the allowance gate reads `monthSpend` and
    answers 503 on a failed read, **every** `action === '…'` branch calls
    `recordUsage` (and the detector that says so is itself run on a broken sample
    that must be reported), the table is locked (RLS on, no `create policy`,
    anon/authenticated revoked, service key granted), the usage module never
    mentions the anon key, the endpoint answers `meter(callerId)` with no dollar
    word in its code, the Usage pane is a percentage plus the two doors and says
    the warning is device-only, and the rail shows `%`. Run side: `api/_usage.ts`
    is bundled with esbuild (Supabase stubbed) and executed — every model the
    server can send to has a price, and the arithmetic is checked line by line:
    per-1M input/output, a cached token charged once at the cached rate, Best at
    $0.75→$1.50 / $3.75→$7.50 / $0.075→$0.15 across 2026-12-31↔2027-01-01, image
    tokens at $30 vs text at $1.50 per 1M, speech at $30 per 1M characters, search
    free inside the pool then $14/1,000 (3.x) and $35/1,000 (2.5), an unpriced
    model throwing rather than costing $0, `meterView` returning exactly
    `usedPct` + `refillsAt` and clamping at 100, and the UTC month / day pool
    boundaries. Run it after touching prices, models, or the meter.

**Never claim a UI behaviour works because it typechecks.** Build it, and open
`dist/index.html` or `npm run preview` when the claim is visual.

There is no headless-browser dependency in this repo, but Chrome is installed on
this machine, so a visual claim *can* still be checked without a person in the
loop: serve the build (`python3 -m http.server 8099 --directory dist`), start
Chrome with `--headless=new --remote-debugging-port=9222`, and drive it over the
DevTools protocol from a throwaway node script — Node 23 carries `WebSocket`, so
there is nothing to install. `Emulation.setDeviceMetricsOverride` sets the width
(which is what makes `useMedia` switch shapes), `Runtime.evaluate` clicks, and
`Page.captureScreenshot` writes a PNG you can look at. That is how Phase 5's three
surfaces were checked; kill both processes afterwards.

For a claim about a **streamed** reply, `python3 -m http.server` is not enough: it
answers the POST at once, so the reply has no text, and every row worth looking at is
drawn only for a message that has text — which is why the phase-6 run below could see
no rows at all. A twenty-line stand-in for `/api/ai` that serves `dist/` and writes
`data: {"text": …}` frames is enough, and its frames must carry **pieces**, never the
reply so far: `src/chat.ts` appends what a frame brings, so cumulative frames make the
app look like it draws its own reply twice. Two more requirements, an hour each: a
copy only succeeds with `Emulation.setFocusEmulationEnabled` (a real window is focused
when a button is clicked) **and** `Browser.grantPermissions` for `clipboardReadWrite`
on the origin; and anything typed has to go through the prototype's own `value` setter
plus an `input` event, because React reads `value` off the event and `field.value = …`
is invisible to it. Aim the assertions at the whole value: a `includes()` on a reply
passes happily while the reply is being drawn twice. The driver itself is thrown away
at the end, as the earlier ones were — but this is the script to rebuild first if the
rows ever regress.

A voice claim needs one more trick, because headless Chrome has no microphone and
its recogniser never produces anything: put a stand-in on `window` **before the
app's bundle loads** — `window.__recs = []; window.SpeechRecognition =
window.webkitSpeechRecognition = function () { window.__recs.push(this) }` — and
then call `rec.onresult({ resultIndex: 0, results: { length: 1, 0: { isFinal:
true, 0: { transcript: '…' } } } })` and wait longer than `SILENCE_MS`. It works
because the voice layer looks the constructor up when the mic is tapped rather than
at import, so a stand-in installed in the page is enough. `file://` will not load an
ESM bundle, so build one `iife` bundle of `src/main.tsx` with the project's own
esbuild first, and define `import.meta.env` for it — Vite defines that, esbuild does
not, and `src/auth.ts` reads it while the module is still evaluating.

---

## 6. The plan — seven phases (history; current status in README's Roadmap)

Locked with the owner. The order matters: each phase removes a lie before the next
one adds a feature. Phases 1-5 are landed. Phases 6-7 come from the owner's own
queue, tracked entry by entry in `IDEAS.md`, and are written out here once an
entry became work.

**Phase 1 — Settings caught up to the mockup. ✅ Done.** 24 rows, 8 new panes
(language, accessibility, billing, security, export, logs, legal, about), the
Account group, `LOG_AREAS` including Library, six icons, `.ftabs` and the
reduce-motion rule. The export pane was folded into Data controls afterwards and
its row removed, so the rail is 22 rows today (§4.11).

**Phase 2 — `src/log.ts`. ✅ Done.**

- `src/log.ts` (78): `LOG_AREAS`, `LogEntry` (`{ id, area, text, ts, status }` — the
  id is the writer's counter, so a list has a stable key), `logEv(draft)` as the
  single writer, `logAll()`, and `useLog(area)` over `useSyncExternalStore`. No
  provider and no context: the log lives at module scope precisely because its
  readers are not each other's parents, so nothing had to be prop-drilled for it.
- `LOG_AREAS` moved here and `Settings.tsx` imports it — the two copies became one.
- Writers, all of them real events: a message sent (`ChatScreen`), a file attached
  or detached (`App`), and a pick in the `+` menu — "Set mode to Build", same for
  role, thinking and model. **Tab switches are deliberately not logged:** a tab is
  a screen, and five of the six still have nothing to say. Their areas fill in as
  those screens gain behaviour, which is the rule the original phase asked for.
- **A page open is not logged either** — that writer was removed, not patched.
  Its first version filed `Opened ${pageTitle}` under `AREA_OF[tab]`, which was
  wrong for the only page that exists: `search` is opened by the shell, not by a
  tab, so standing on Guild wrote "Guild · Opened Search" about a tab with no
  features. A row for an action that did not happen is the one thing §1.3 forbids.
  `AREA_OF` is deleted with it; both return when a page carries the tab it belongs
  to (then `Record<TabId, LogFiled>` is the right type for the job it did here).
- One of the three readers is wired — Settings → Logs, filtered by the pill you're
  on. The panel's Activity zone waits for Phase 4's rebuild and Console's Activity
  card waits for Console: both read the same `useLog`, so wiring them later is
  reading, not rebuilding. Building them now would have meant designing two
  surfaces this plan already owns.
- **The cost of that, named:** the log is write-mostly and nearly invisible today —
  its rows are readable in one place, three taps into Settings, while the header's
  clock button (the mockup's own way in, line 164) still opens Context. Everything
  it records, it records where nobody is looking. Phase 4's Activity zone is what
  makes the log visible on every screen, and until then this phase is a writer with
  no audience.
- Persistence: memory only, on purpose. Storing it would put a growing list inside
  every export and inside "Delete everything", so the pane says out loud that rows
  live in this session.
- Verified: build green at 54 modules (one more than before — this file), CSS
  23.13 kB, JS 270.15 kB; `dist/assets/*.css` carries `.hi`, `.dt` and the three
  dots; `grep` says `logEv` has one definition and four call sites (the fifth was
  the page-open writer, removed below).

**Phase 3 — the `+` menu's turn window. ✅ Done.**

- The missing half was the contract, not the UI: the five sections and `setTurn`
  already existed, and what they *become* on send lived nowhere.
  **`src/request.ts` (220)** now owns it — `TurnRequest` (the shape this phase
  named), `buildRequest`, `directives()`, `modelKey`, `refsToAttachments`,
  `historyOf`, `toApiBody`.
- Two of its decisions were read off the two ends rather than invented: the
  settings travel as prose inside `systemPrompt` (mockup 1644 composed at 1872,
  not five fields), and the model travels as the server's *key* (`lite`/`best`)
  because its table falls back silently on anything else. Locked in §4.12.
- `BASE_PROMPT` is written fresh: the mockup's own paragraph (1626) names the
  owner, and this repo carries no real name (§3).
- Plumbing the shape required, and nothing beyond it: `Ref` moved from
  `RightPanel` to `nav.ts`, and `refs`/`detach` joined `NavContext`, because the
  send path is a second reader of the attached list and no prop can reach it. The
  panel reads them from `useNav()`; App passes neither any more.
- `ChatScreen` builds the **body** for each message and keeps it on the message,
  composed after the mode moved — so a later pick in `+` cannot rewrite how an
  earlier message was asked. This was not the first shape tried: the module was
  written and left uncalled, and Rollup tree-shook all of it out of `dist`, which
  meant its only proof of life was a scratch script. Building the body on send is
  what makes it real, and the bundle shows it (`CHAT SETTINGS`, `chatStream`).
- Verified: `npm run build` green at **55 modules** (one more — this file), CSS
  23.13 kB unchanged, JS 272.57 kB (its 1.6 kB is the request module's real
  weight, now that it is not tree-shaken); `dist/assets/index-*.js` carries `CHAT
  SETTINGS` and `chatStream` and does **not** carry `gemini-3.5-flash-lite` or
  "What is in this document?" — the two things that belong to the other end; §5
  check 6 ran **45 assertions, 0 failures**, then was deleted. Both anti-drift
  assertions were shown to have teeth: the scans extract `['lite','best']` from
  `MODEL_IDS` and exactly six keys from the `chatStream` branch, so a renamed key
  fails the check instead of passing it.
- **Handed on, not dropped:** the body *is* posted now — the sender landed in
  Phase 6 (§3, "The sender") — and what is still handed on is everything the model
  would *do* with it: no tool set travels, because nothing asks for tools, and a PDF
  ref is still a label with no bytes. Thinking/Model are still invisible on the
  chip, which is Phase 5's own item.

**Phase 4 — panel rebuild. ✅ Done.**

- `App.tsx:219`: `openPanel('context')` → `'activity'`, and the header button's
  `aria-label` (`Header.tsx`) changed from "Context" to "Activity" with it.
- `PanelView` is `'context' | 'activity' | 'studio'` (`nav.ts`). The owner chose
  **tabs, not one stacked scroll**: the three answers are exclusive, so switching
  beats stacking a growing log under a fixed list — and the mockup, which has no
  panel at all, never tabs one.
- The pill row **stayed**; the readings changed. Code and Preview merged into
  Studio (one honest empty naming the sandbox) instead of the row being deleted:
  two tabs holding two versions of nothing was the defect, not the row. Their
  `code` / `eye` glyphs stay in the registry, drawn and unread, for Phase 6.
- Activity reads `src/log.ts` through `useLog()`, wearing the same `.hi`/`.dt`
  classes as Settings → Logs: one list behind two doors.
- **This closes Phase 2's named cost.** The log had one reader three taps into
  Settings; the clock button now opens it from any screen, and the panel's own
  line says it is this session only and where to filter by area.
- Still open here: "Always in context" is furniture and should be driven or
  labelled; Studio's sandbox is still an empty.
- Verified: build green at 54 modules, CSS 23.13 kB, JS 270.79 kB; a throwaway
  SSR check (15 assertions with rows, 12 against an empty log) rendered all three
  readings and passed, then was deleted.

**Phase 5 — the turn window, and chips that tell the truth. ✅ Done.**
Two halves of one change, from `IDEAS.md` I1-I4, under §4.13.

- **`+` is the window Settings already is.** `useMedia('(min-width:900px)')` — moved
  out of `Settings.tsx` into `src/useMedia.ts` so the two overlays read one
  breakpoint instead of two copies — picks the shape: a full sheet on a phone, which
  lists the five sections; a scrim + modal at desktop width, whose rail *is* that
  list. Only the container is new (`.addWin`, z-49): the rail, head, body and pane
  are Settings' own `.smodal/.stabs/.stab/.spanel/.shead/.sbody` rules, shared on
  purpose rather than copied, so the two overlays cannot drift apart. Each rail row
  carries that setting's live value (Ask / Default / — / Balanced / Auto), which is
  what keeps the window one screen tall. The bottom sheet of five stacked sections
  went, and `Sheet.tsx` with it: `+` was its only user, so it was dead the moment
  the window changed shape.
- **`+` stopped attaching** (§4.3). Its Context section is retired; "Attach a file…"
  went with it, and so did `App.tsx`'s `openAddPage('projects')` branch — the moment
  nothing called it, it was unreachable code. The rail's Context group is
  `Attach an item · Scope to a project` again (§4.7). "Attach an item" now calls
  `pickFile()` — the same one input the paperclip opens (§4.4) — instead of opening
  a window that can no longer attach anything.
- **The chip row tells the truth** (I4). `Composer` draws one read-only pill per
  setting that is not at its default (Mode always, then Role / Skill / Thinking /
  Model) instead of the hardcoded `mode · role · skill`, so Thinking and Model
  surface on the chip for the first time. The defaults are read off `DEFAULT_TURN`,
  so a changed default cannot leave a stale pill. Every pill opens the window and
  none of them writes — the mockup's own later draft (`chips10HTML`, 1341) gave each
  pill an × to clear it, which here would have been a second writer (§4.13).
- **The panel states the five read-only.** Context gained a "How Eumae answers"
  block (Mode / Role / Skill / Thinking / Model) and a line saying where they are
  set; its empty state stopped pointing at `+` to attach and names the paperclip
  (I3). It writes nothing: `+` is the only writer.
- Verified: `npm run build` green at **55 modules** — `Sheet.tsx` out, `useMedia.ts`
  in, so the count is unchanged — CSS **22.66 kB** (down from 23.13: the sheet's
  rules went, the window's container is small) and JS **274.55 kB** (up ~2 kB).
  §5 check 7 ran **28 assertions, 0 failures**; the built `dist` carries `addWin` /
  `How Eumae answers` / `Scope to a project` once each and `Attach a file` not at
  all. The three surfaces were then **looked at in a headless Chrome** against the
  built `dist` (over the DevTools protocol, no new dependency): the desktop window
  as a scrim + rail + Mode pane, the phone window as a full sheet, the panel's
  Context reading with the rail's returned row and the chip row showing `Ask ▾`.
  History: `3735 → 3935` lines across src + api.
- **Handed on, not dropped:** where a project scope is actually *chosen* is still
  the owner's call — the rail row is inert until a project screen exists, and it
  must not become a second writer (§4.13). I3's fuller form (attaching from the
  panel) is not built, because attaching is the paperclip's and the panel reads it
  back. "Always in context" is still furniture (I8). **I9 landed afterwards, as a
  separate piece of work** — the mic and read aloud are live (§3, "The voice").

**Phase 6 — sandbox, artifacts, `/api/ai`.** Studio artifacts and the panel's
Studio reading get something real; the UI finally calls `api/ai.ts`; an auth
screen exists, since the API rejects every unsigned call by design. **The log's
second layer lands here too** (`IDEAS.md` I5): `LogEntry` grows `who`, `phase` and
`type`, and Eumae's own rows appear for the first time — which is also the first
moment anything in the log is not the owner acting.

Two pieces of this phase had already landed before it, and they narrowed it rather
than being part of it: **the voice layer** (§3 — the mic types and read aloud
speaks, both from the mockup) and **the request** (Phase 3's `src/request.ts`). A
third landed after them: **the sign-in screen** (§3, `src/auth.ts` + Settings'
Security pane), so the 401 is no longer the end of the story — read aloud sends a
real token and a configured deployment can be signed into.

**The AI half has landed too.** The sender is `src/chat.ts` (§3): the body from
`src/request.ts` posted to `/api/ai` with the caller's token, the SSE frames read
back, the reply drawn in the thread as it arrives — with the mockup's own three
dots (`.wxpill`, 1836/1866) while it is on the way and a sentence under it when it
did not arrive whole — and the mockup's row beneath every message (`rowA`/`rowU`,
1642/1643): Copy on both, Read aloud under a reply, Edit under your own. Copy's
receipt is wove's and is the only one — the tick — because a toast covers the words
just copied; Edit is this side's own two messages short of wove's, since the box
replaces the bubble in place and the thread is cut from that message on. Read aloud
speaks the reply whatever its length, and `ChatScreen` also calls `speak` on a reply
when the turn came in by voice (1902), which is the flag the voice layer already
carried across `send`. What is left of Phase 6 is everything that is not chat:
Studio artifacts, the panel's Studio reading, and the log's second layer (I5).

**Verified**, because a UI claim that only typechecks is not a claim (§5): `npm run
build` green at **103 modules** (CSS 24.35 kB, JS 227.81 kB plus the 292.34 kB auth
chunk), `check:chat` 15 of 15, `check:chat:selftest` 9 of 9, `check:voice` 25 of
25, `check:voice:selftest` 25 of 25, `check:models:selftest` 11 of 11 — and then the
built app itself, driven in headless Chrome over the DevTools protocol (§5),
**23 of 23 verdicts holding** on 2026-10-08. That driver is a throwaway script: it
serves `dist/` behind a twenty-line stand-in for `/api/ai` (a real file server
refuses the POST, and every row this phase is about is drawn only for a message
that has text), posts one message, and then watches — the three dots caught
mid-stream, the reply arriving piece by piece, the row appearing under it only once
it is whole, `rowU` reading Copy then Edit and `rowA` Copy then Read aloud, the tick
where the copy was, the clipboard actually holding the message, the edit box opening
on the words with that message's row stepping out of the way, the box's own
geometry, Escape closing it with the message untouched, Send cutting the thread from
that message on and re-sending in one breath, and Enter doing what Send does while
Shift+Enter keeps the box open. A PNG at every step. Settings → Logs and
Settings → Voice were the previous run's findings and still stand.

**Two things that run found, and both were real.** The edit box came out **185px
wide in a 720px thread, with the browser's own drag grip in its bottom corner**: it
is sized as a percentage, and `.msgCol` is a flex item — sized to its text, so it
has no width for a percentage to resolve against, and 85% came out as `auto`, the
width of an empty textarea's twenty columns. Opening the box now gives the column a
width (`.msgCol.editing`, 80%, the same rule a bubble has), the box fills it up to
520, `resize` is `none`, and `ChatScreen` grows the field from `scrollHeight` the way
`Composer.tsx` does, capped at the same 160px. And the reply arrived **with its
first sentences written twice**, which read exactly like the app appending frames it
had already appended — and was the harness: the stand-in sent the whole reply so far
in every frame while `src/chat.ts` appends what a frame brings, as the real server
does (§5). The first run's 17 verdicts were green through all of it, because the one
reading the reply asked whether it *contained* the right words; it compares the whole
text now. A check that cannot fail is not a check.

**Phase 7 — the Logs lens.** The deep dive, in Settings rather than the panel
(`IDEAS.md` I6-I7): one filter object (`{ who?, phase?, type?, area?, q? }`)
behind one `useLog`, the area pills demoted to presets, a picker for the facets
and a box for words. It waits on Phase 6 on purpose — a lens over one dimension
is the pill row again.

**Phase 8 — safety nets + photo-pointer + store delete (2026-10-11).** The
enterprise floor: CI runs `typecheck + build + check:*:selftest` on every push
(~15 lines YAML, blocks broken ships); add `esbuild` to devDeps (checks import
it but it is not declared — fresh installs crash); ESLint + Prettier so style
stops being argued; an error boundary so a crash is a message not a white
screen; `.nvmrc` so Node pins. Same batch: messages stop carrying base64 (§4.15
— pointer only, bytes looked up at send/preview, 1600px max + thumbnail), and
`src/store/` is deleted (dead, §4.14). Small, safe, makes every later phase cheaper.

**Phase 9 — split the monoliths (2026-10-11).** No rewrites, just slices:
`Settings.tsx` (896) → one file per pane + shell; `voice.ts` (778) →
`listen.ts` / `speak.ts` / `session.ts`; `tokens.css` (778) → tokens + per-screen
sheets. Same code, smaller files — one-pane edits stop breaking other panes,
and agent coders stop losing context.

**Phase 10 — Supabase data layer (2026-10-11).** §4.16 made real, one table at a
time: threads → notes → uploads index → log → memory. Browser stays as offline
cache + write-through; one Export covers all keys; Delete everything means
everything. Do not add a sixth local key without a migration plan.

**Phase 11 — harness + Studio artifacts (2026-10-11).** The hands: a tool
registry + permission checks + runner. `chatStream` already carries
`functionCall` — wire `generate_image` end-to-end first (half-there), then
`save_note`, `search_library`, `make_task`. Every tool call logs. Studio's
reading stops being an honest empty when the first artifact lands. This is what
makes Chat valuable — and what lets Eumae compete rather than just converse.

**Phase 12 — memory (2026-10-11).** Three layers: (a) the 24-turn window (have
it), (b) auto-summaries of old threads stored in Supabase, (c) sticky facts
("prefers short answers") — searchable, editable in Settings, wiped by Delete
everything. Then Console → Classroom → Guild, one room at a time, style-checked
against wove-branch, desktop + mobile together.

---

## 7. Known gaps and deliberately deferred work

> **Note (2026-12-21):** entries below were written before the server migration
> (S0–S7, §0). Where one conflicts with §0 — "no tool runs", "nothing replies
> yet", "the server answers only two actions" — §0 wins; the rest is still the
> list of open work.

- **The owner's open ideas live in `IDEAS.md`.** They are neither defects nor
  commitments: the file says whether each one landed in a phase or is still
  waiting. I1-I4 landed in Phase 5 (2026-10-07, struck through there). Still open:
  **where a project scope is chosen** — the rail row is back but inert, and it must
  not become a second writer (§4.13); the log has one dimension — area — so nothing
  can be filtered by actor (I5); Settings → Logs is still pills-only (I6);
  "Always in context" is still furniture (I8). **I9 landed**: the mic is live, and
  so is read aloud (§3, "The voice").
- **~41 rail rows are inert.** `MenuItem` is only `{label, icon}` (`pageMenu.ts:3-6`).
  Tasks, Events, Calendar, Goals, Projects, Notes, Flows, Favorites, Sources,
  Contacts, Messages, Requests, courses, digests, and "Scope to a project" all
  render, and clicking one only toasts "…arrives with its screen" (`App.tsx:198`).
  To make them real,
  `MenuItem` needs something like `{ page?: string; action?: string; filter?: string }`
  and every row a target; the mockup's last `pD` says which rows belong to which tab.
- ~~Five tab screens are 11-line stubs~~ — resolved: all six screens are real
  (Oct 2026).
- **A page open is not logged.** Removed in Phase 2 rather than patched: the only
  page in `PAGES` is `search`, which the shell opens, so filing it under the current
  tab wrote "Guild · Opened Search" about a tab with no features. It comes back when
  a page carries the tab it belongs to.
- **`EumaeState` is an empty interface** and `StoreProvider` holds nothing.
  `Actor` / `ActionStamp` / `SavedItem` exist unused — a hint at the intended shape
  (every saved item has an owner, timestamps and a history of actions).
- **No chat persistence.** `ChatScreen`'s messages die with the tab.
- **The server is reachable now, for two actions, and only on a configured
  deployment.** The lock is still the endpoint's first act (`ai.ts:158`,
  `verifyCaller` at 158-168), and `src/auth.ts` is how a person gets past it. Two
  clauses matter here and neither is a defect:
  - **A deployment has to carry the two `VITE_` variables.** They are read at build
    time, so a site built without them shows "This build has no sign-in configured"
    and can sign nobody in. The four server-side keys were already in Vercel; these
    two are the same Supabase project and need adding there as well.
  - **Chat posts now.** `chatStream` and `speak` are the two actions the UI calls
    (`src/chat.ts` and `src/voice.ts`, both asking for the token at the moment of
    sending rather than keeping one), so a signed-in person on a configured
    deployment gets a reply and can hear it. Nothing on this machine can watch that
    happen — see the next entry.
- **Every branch needs sign-in configured now, so this is a deployment requirement
  rather than a someday item.** This line sends `accessToken()`, so a signed-out
  visitor gets the 401 sentence. For the live site to work at all the Vercel project
  must build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set (Vite inlines
  them at build time) and Supabase must allow the deployment's URL as a redirect.
  Without both, the sign-in screen cannot sign anyone in and every send answers
  "Sign in to get a reply" — there is no login-free branch to fall back on, since
  `stage/0-foundation` carries this same commit. **Check Vercel's own *Production
  Branch* setting too** — it lives in Vercel, not in Git, and does not follow a
  change of the repo's default branch. Which of the two names it holds no longer
  matters, but it has to be one of them: a third name, or a deleted one, means
  pushes stop triggering production deploys.
- **The reply is not persisted, and no tool runs.** `ChatScreen`'s messages die with
  the tab, and a `{ functionCall }` frame is returned by `src/chat.ts` and drawn
  nowhere, because there is no harness — the mockup declares `generate_image` and
  nothing executes it either (`{ grounding }` is carried for the same reason:
  nothing asks for search yet). §5 check 6 is still the other guard on the mapping
  (`modelKey` above all), and a PDF ref (a label with no bytes) still cannot become
  an attachment.
- **Nothing on this machine can test the signed-in path.** There is no Supabase
  project, no key and no `.env.local` here, so the token is built and sent but the
  grant-or-refuse has never been watched: the browser work verified the run-up — the
  form, the request leaving, and the sentence that comes back when it fails — and
  not the voice itself. Hearing Google's voice needs the deployment plus one
  sign-in, and that is the owner's half.
- **The panel's "Always in context" list is static furniture.**
- **The voice list — settled, and it was the owner's call.** The pane used to list
  Nova, Alloy, Onyx and Shimmer (the mockup's own labels, 613 and 692) while the
  server speaks Google's Chirp 3: HD voices, so all four sounded the same: the
  sample sent no voice at all rather than send one that would be ignored. The call
  was the real list — six of the thirty Google lists for US English, in
  `src/voices.ts` (§3, "The voices") — Achernar first because the server falls back
  to it, and the name now travels with the speak request. §5 check 9 is what keeps
  the list, Google's own genders and the server's default in agreement. Which six
  they are is still a product decision; it is now a one-word edit in that file.
- **Personal data — fixed.** The account cards render an `ACCOUNT` placeholder
  instead of the owner's real name and email. If a profile editor ever lands, keep
  the value out of the source; this file ships to the public.
- **No `.nvmrc`.** This entry used to say there was no `.env.example` and no
  `vercel.json` either; both landed with the AI-layer guardrails (`maxDuration: 60`),
  so what is left is the one file. `.env.example` names six variables now: the four
  server-side ones, plus the `VITE_SUPABASE_*` pair that it had deliberately left out
  until browser code read it. `src/auth.ts` reads them, so they are named — and
  anything secret must never carry that prefix, because Vite inlines it.
- **No `main` branch** — outdated. The default is `main` (verified 2026-10-11);
  earlier names (`stage/0-foundation`, `rebuild/0-foundation`) are history.
- Fixed in `6cb3f4d`, listed so it isn't "fixed" twice: `.gitignore`'s `.DS_Store/`
  had a trailing slash, so it only ever matched a *directory* of that name and the
  file was never ignored.

## 8. Production-readiness gaps (the "enterprise" list)

Explained to the owner in plain language 2026-10-11: he wants enterprise-grade —
harness, memory, all six views real on desktop + mobile, competing with frontier
AI apps. Ordered below. Phases 8-12 in §6 are the build order; this section is
the checklist behind them.

**Phase 8 batch — an afternoon, high payoff**

1. **CI.** `.github/workflows/ci.yml`: checkout, `actions/setup-node` (Node 24 or
   `node-version-file: package.json`), `npm ci`, `npm run build`, all three
   selftests. Blocks broken ships. **Also add `esbuild` to devDeps** — `checks/`
   imports it and it is undeclared, so fresh installs crash.
2. **ESLint + Prettier.** `typescript-eslint` plus `eslint-plugin-react-hooks`
   (`rules-of-hooks` matters: this codebase calls `useStored` inside a component
   body), then Prettier for formatting. Add `npm run lint` and call it from CI.
3. **An error boundary**: one component around `<App />` with a message and a
   reload button; today a render error is a white screen.
4. **`.nvmrc`** (pins Node 24) + photo-pointer fix (§4.15) + `src/store/` delete (§4.14).

**Later — Phases 9-12**

4. **Tests (vitest).** Promote §5's nine checks (checks 8 and 9 are already scripts
   in `checks/`, and leave no scratch copy behind, so they are the shape the others
   should land in). Cheapest high-value order: the
   theme boot cases, the settings integrity check, `useStored` round-trip plus the
   export/wipe prefix behaviour, then `logEv` from Phase 2, then check 6 from
   Phase 3 — which is the cheapest of the lot, because `src/request.ts` has no
   runtime imports and its two anti-drift assertions already parse `api/ai.ts`
   from a string. A node environment is enough — only reach for `jsdom` if a test
   needs `localStorage`, and the boot script can be tested by string injection
   instead.

4. **`.env.example` + boot-time validation** — **mostly landed** with the
   AI-layer guardrails: `.env.example` names six keys with no values, and each
   server-side one now fails loudly with its own name where it is read (a missing
   Gemini key is a 500 saying so, a missing TTS key a 501 saying so, an
   unconfigured Supabase a 500 saying so) instead of a vague 500. The `VITE_*` pair
   is named too since `src/auth.ts` reads it, and its absence is a *screen* saying
   so rather than an error. What is left is one validation pass over the four at
   boot rather than three checks down inside the handler.
5. **An error boundary**: one component around `<App />` with a message and a
   reload button; today a render error is a white screen.
6. **`vercel.json`'s rewrites**: the file itself landed with the AI layer
   (`maxDuration: 60`); what it still needs is the SPA rewrite so a deep link does
   not 404 on Vercel.
7. **Build hygiene**: sourcemaps in production, `manualChunks` to split React out
   (one 270 kB chunk today), and a size ceiling.
8. **Monitoring (Sentry).** A flight recorder: which screen crashed, on what
   device, how many hit it. Without it, users leave silently. Add before charging
   anyone, with alerts on failure spikes.
9. **Rate limits + per-user quota on `/api/ai`.** Any signed-in caller can burn the
   Google bill today (15MB image path included). Add per-minute caps before public launch.
10. **Security headers + SPA rewrite** (`vercel.json` has `maxDuration: 60`; still
   needs the rewrite so deep links don't 404).

**Whenever**: `.nvmrc`, `CONTRIBUTING.md`, a PR template, and a decision about
license and repo visibility (the repo currently carries a real name and email).

**Not needed at this size** — say so plainly if asked: coverage thresholds,
staging environments, PR review bots, monorepo tooling, Docker, feature flags.

---

## 9. Gotchas

- **`dist/` and `node_modules/` are gitignored.** Never `git add -f` them.
- **`noUnusedLocals` / `noUnusedParameters` / `noFallthroughCasesInSwitch` are on**:
  an unused import or variable fails the build, not just the linter.
- **`npm run dev` does not serve `/api`.** Use `vercel dev` for the server path.
- **The build is slow in-session.** Background it and poll the log; don't block.
- **Tool payload limits:** a single file write over ~6k characters is rejected —
  split it into chunks, as this file was.
- **A lone `/` in the composer opens the `+` window** (mockup line 1278). Intentional.
- **`refs` are matched by `label`**, so two files with the same name collide (that
  produces a toast, deliberately).
- **Secrets:** `api/ai.ts` must keep reading `process.env`. There is no `.env` in
  the repo and there must never be one; a hardcoded key would be a public leak.
- **Double writers are this project's recurring bug class.** Before adding a
  control, ask which single thing already owns that state. The latest instance sat
  in the rail itself — two rows opening one pane — merged in §4.11.
- **The mockups are outside the repo.** If the Desktop files move, the line-number
  citations in the comments go stale; that is a known, accepted weakness.

---

*Written in commit `ae1bd6f`, the one that added this file, on `stage/0-foundation`
(the day this work was first pushed to GitHub). The code map in §2 is measured from
the tree as it stands today. If you change a locked decision, change §4 in the same
commit — this file is the handoff, and a stale handoff is worse than none.*

*One history rewrite so far: the owner's real email was stripped from 20 commits and
the real name and address from the file contents of 2 commits, so every hash in older
notes and links is dead. The pre-rewrite tip survives locally as `backup/pre-rewrite`.*

## Eumae's tools (api/_tools/ + src/eumae/ + api/act.ts)

Moved from `src/eumae/` to `api/_tools/` in S3a–S7 (2026-12-19 to 21): the
server runs the real registry, and the browser only sends the turn, draws the
plan card and posts the person's decision. The code map is in §2.
- `schema.ts`: the tool form language. It's sent to Gemini and checked deep on every call (every item in a list, real dates, HH:MM, enums, unknown fields refused).
- `catalog.ts`: the words of every action — name, risk, the description the model reads, the form, the declared refs. Imports only `./schema`; `/api/ai` builds its tool list from this one file.
- `registry.ts`: every action Eumae can take. Each has a name, risk (read/write/danger), form, `verify` (ids exist, events have times…), `preview` (plan-card lines) and `run` (calls the store functions). Every create takes a LIST, with no singular creates. Tasks are things you finish; events happen at a time.
- `dispatcher.ts`: the single door. Reads run at once. Writes are staged on a plan and never run when the model calls them. `executePlan` runs the approved plan as one unit (snapshot, run, roll back everything on any failure), and `undoPlan` restores it.
- `screen.ts`: refuses an unknown name, a bad form or an unreadable date/time before dispatch, in the dispatcher's own sentences.
- `when.ts`, `guess.ts`: dates and times worked out by code from the person's words; a detail the person never said is flagged so the model names it before approval.
- `rows.ts`: the caller's own `items` rows — paged reads (1,000 a page), a 4 MB ceiling a turn, write-back and restore as the caller.
- `plans.ts`: `public.plans` (`supabase/003_plans.sql`) — stage, read, conditional claim (`pending → running`), finish.
- `turn.ts`: one turn on the server. Stream, dispatch, feed each result back, up to 6 rounds inside a 40-second budget, one usage row per round.
- Browser side (`src/eumae/`, 232 lines): `loop.ts` (one POST to `/api/ai`), `plan.ts` (the `Plan`/`PlanStep` types both sides share), `thing.ts` (the "make me a thing" rule, pure so the server can read it). `src/act.ts` is the POST to `/api/act`; `api/act.ts` is approve / cancel / undo as the caller — re-verifies every step, writes nothing on a failure, keeps the `before` snapshots Undo restores, and returns the four device acts (skin, pin, download, open) to the browser.
- `prompt.ts` is gone: the prompt lives in `api/_prompts.ts`, and memory + CURRENT STATE come from the caller's own rows (`api/_memory.ts`, `api/_state.ts`).
- UI: `components/PlanCard.tsx` (Approve / Cancel, receipt, Undo, open chips), used in ChatScreen and the office Eumae chat.
- Adding a manual feature means adding its action here, so Eumae can do it too (parity rule). Then add a case to `checks/eumae.mjs`.
