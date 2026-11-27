# AUDIT.md — what Eumae actually does

Read this before claiming anything works. One row per claim, one verdict, and a
verdict is earned by reading code or running a check — never by reading a doc.

**Last full pass:** 2026-11-26, `main` @ `a5e6d60`. **Second pass (rows 1, 7, 10, 15):** 2026-11-26 evening, `main` @ `4ef1b4a`.
`node checks/all.mjs` → **27 of 27 pass** (re-run at `4ef1b4a`: same), 1 skipped (`check:models` needs a
Google key). `node checks/classroom.mjs` → **11 of 11**.

## How to read a verdict

| Verdict | Means |
|---|---|
| **works** | the path exists, is reachable from the UI, and a check or a person watched it work |
| **wired, unproven** | the code exists and is reachable; nobody has watched it end to end |
| **half** | one half of the promise is real and the other half is not |
| **fake** | a screen shows something no code produces — a hardcoded number, a seed |
| **missing** | promised in a prompt, in VISION, or on a screen, with no code behind it |
| **open** | this pass did not reach it; the method is named so the next pass can |

## The table

| # | Claim | Verdict | Where it stands |
|---|---|---|---|
| 1 | Memory reaches the model | **missing** | stored + synced + editable (`Settings.tsx:172`, `sync.ts` `MEMS_KEY`, server `rules` merged at `:541`); never sent — no field in `api/_prompts.ts`, no `remember` tool. Same for Settings → Personalization (`useStored('personalization')`, `Settings.tsx:202`): saved, never read by `request.ts` or `api/`. VISION §11.8, STANDARD 3.8 |
| 2 | A long thread keeps its beginning | **half** | the last 24 turns go up (`request.ts:142`, `slice(0,24)` in `api/ai.ts`); turn 25 drops turn 1 silently, and nothing summarizes |
| 3 | Classroom: the Digest keeps a link | **works** | `addDigest` / `removeDigest`; empty array ≠ never saved, so seeds cannot resurrect. Checks `digest-keeps`, `digest-dedupes`, `digest-empty-stays-empty` |
| 4 | Classroom: a course carries a real deck | **works** | `flashcards` / `isCardKnown` / `markCardKnown` on the course record. Checks `flashcards`, `normalize-keeps-new-fields` |
| 5 | Classroom: a finished lesson survives a reload | **works** | `markLessonDone` spreads `{...s}` instead of clobbering; check `no-store-clobber` |
| 6 | Classroom: the courses themselves | **half** | shape, lessons, quiz and sections render and score (11 checks), but the seeded courses are still seed and no lesson body can be edited by hand |
| 7 | Every tool the prompt names exists | **works** | diffed 2026-11-26: every snake_case name in `api/_prompts.ts` and `src/eumae/prompt.ts` is one of the 58 `name:` declarations in `src/eumae/registry.ts`, or `drop_plan_lines` (`dispatcher.ts:69`). The prompt's "can't yet" line (flows, Studio, Classroom, Guild, settings) matches what is missing. Re-run the diff whenever the prompt or registry changes |
| 8 | Sandbox: make → preview → save → version → reopen | **wired, unproven** | the pieces exist across `StudioChat`, `ViewPage`, `StudioItemPage` versions; no end-to-end run is recorded |
| 9 | Image generation | **wired, unproven** | real path — `action === 'generateImage'` at `api/ai.ts:737`; nobody produced an image this pass |
| 10 | Sync covers every store | **half** | `sync.ts:50-65` maps 16 kinds (tasks, lists, notes, events, goals, projects, roles, flows, threads, sandbox, studio chats, library, dash, guild dash, guild, classroom) + memories (`:414`). **Not synced:** uploaded files (`uploads.ts`, IndexedDB `eumae-uploads` + `eumae:uploads` index — the biggest gap: a Library file's attachment stays on one device), Personalization, Automations (`autos`), the pinned project (`eumae:pinnedProject`; `restoreProjects` reuses the local pin), skin, theme, voice/voiceLang/voiceSpeed, notif, a11y. Device-only by design and fine: nav, currentThread, office tabs, pending brief/draft, studio-ui, flowsTab. `check:sync` passes (15) |
| 11 | Settings → Connectors says "2 connected" | **fake** | hardcoded (`Settings.tsx:339`), and the two rows at `:691-692` say connected for Gmail and Google Calendar while nothing is connected |
| 12 | Settings → Automations shows two | **fake unless proven** | `autos` is seeded (`Settings.tsx:176`); `src/flows.ts` exists, but nobody has watched a scheduled flow fire |
| 13 | Guild invite links work | **half** | the link is built (`guild.ts:537`) and its own comment says "no one reads it so far" (`:531`) — nothing consumes `?invite=` |
| 14 | Every artifact says who made it | **missing** | `src/log.ts` records the change, not the hand: no `by` anywhere. `hist` on a file has `{v, b, at}` |
| 15 | Home / Desk | **half (corrected)** | the switches DO have views: `src/screens/HomeScreen.tsx` (160) renders from `App.tsx:734` when `homeOn()`, with apps mode, `HomeHandle` and `AppSwitch`; `src/components/shell/Desk.tsx` (96) is the desktop home behind `deskOn()`. What is missing is the VISION §11.5 kind: today both are **launchers of features** (tiles = apps + pages made in chat), not a view of real artifacts with progress and author. I57 |
| 16 | Lesson / sheet / deck hand editors | **missing** | `EDITABLE` (`StudioItemPage.tsx:15` = `DOC`, `WEB`, `LINK`, `COURSE`, `DIGEST`) → `EditPage`, a textarea over a **Library file's** body. Lessons, sheets and decks have no editor at all. VISION §11.4, I63 |

## What this pass proved, with the line that proves it

- `main` == `origin/main` == `a5e6d60`; `git status` clean; the parked look is a
  tag (`alt-look` → `c0dcfd2`), not a branch that can be merged by accident.
- The Classroom and Guild screens are byte-identical to the approved look:
  `tokens.css`, `ClassroomScreen.tsx`, `GuildScreen.tsx`, `GuildSectionPage.tsx`
  and `App.tsx` all hash the same as `origin/main`.
- Memory is not broken; it is **unplugged** — and the four lines above are the
  whole proof, not an opinion.

## The order this implies

1. **Wiring before features.** Row 1 is the only row where the app misleads a
   person about something they are actively relying on.
2. **Row 7 before promising anything else in the prompt.** A promised tool that
   does not exist is a failure the model will produce on a person's behalf.
3. **Row 10 before adding a store.** Silent loss is worse than a visible gap.
4. **Rows 11, 12, 15 before the next demo.** Three surfaces currently describe a
   product that does not exist, and the house rule is that honesty is what gets
   noticed.

## How to keep this file honest

- A row changes verdict only with evidence in the same commit: a check name, a
  file and line, or a dated note saying what was watched.
- New claims in `VISION.md` get a row here on the same day. If a row cannot be
  written, the claim is not ready to be written down.
- "Half" is not a criticism of the work; it is the shape of a promise that has
  two halves and shipped one.
