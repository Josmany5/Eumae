# Eumae — Build Phases (full spec)

Written 2026-10-01. Maps every piece of the build plan (`eumae-full-build.md`, 1,023 lines) and the 25 fleshed-out AI ideas (`ai-ideas-fleshed-out.md`) into sequenced phases with features, tech specs, functions/modules, and code touchpoints.

Standing laws across all phases: his phone test is the final verdict on every phase. No phase starts until the previous gate is met. Open-source commodity, build the moat in-house. Additive — a new phase never rewrites what a previous phase proved. No invented words anywhere (A1274). "If Eumae can't edit it, it doesn't ship" (A1133).

---

## Phase 0 — The backend gets a home

**Objective:** Everything the plan needs that Vercel serverless cannot do: always-on scheduler, persistent connections, a real database, background workers.

**Features (from the build plan):**
- Postgres + pgvector live (build plan: Supabase backend, auth, sync — LOCKED later-phase; A1058 backend reference model; A1059 rent-by-the-second)
- API serving the existing web app off serverless
- Cron worker proving the scheduler end to end (build plan: A1068 ops sequencing — Sentry + uptime + Clerk + Stripe; A2008 backend playbook — integrations via Composio/Pipedream/Nango, browser via Browserbase, all rented not built)
- Backups with a verified restore

**Tech specs:**
- Infra: one VPS (Hetzner CX22-class, ~$5–10/mo). Docker Compose: `api` (Node), `postgres:16` + `pgvector`, `worker` (cron jobs), `caddy` or nginx (TLS).
- OR managed: Supabase hosted (Postgres + auth + storage) with the VPS running only api + worker. Cheaper in hours, slightly more in dollars. Decide once.
- Auth: Clerk (per A1068) or Supabase Auth. One permission screen per integration later (A2009 Path C for Google).
- Observability: Sentry + an uptime monitor from day one (A1068).
- Tables created in Phase 0: `users`, `connected_accounts`, `action_runs` (stub), `telemetry_events` (stub). Everything else per phase, each table defined one by one with his approval (A708).

**Functions & modules:**
- `GET /health` — deep check (db reachable, worker heartbeat).
- `scripts/deploy.sh` — one-command deploy from the working copy.
- `scripts/backup.sh` / `scripts/restore.sh` — nightly pg_dump to object storage; restore verified monthly.
- Worker heartbeat: every cron job writes `worker_heartbeats`; missing heartbeat pages.

**Code touchpoints:** new `~/workspace/eumae-server/` (or `/server` in the wove repo — decide once, not both). The web app's `/api/*` routes become thin proxies or move entirely.

**Exit gate:** Web app runs against the new backend. One scheduled job fires reliably for a week. A restore from backup has been done once, for real.

**Not in this phase:** Anything user-facing. No features. Plumbing only.

---

## Phase 1 — The v1 product (web, one user: Josmany)

**Objective:** The loop working end to end on the web app. Two beats: **1a — YC demo (→ Nov 2):** chat (text + voice) → create-from-chat (3–4 types, flawless) → glass box lite → Library. **1b — v1 complete:** the five-tab shell, routines, focus, meeting minutes, filing, briefs, permissions.

### 1a — YC demo

**Features:**
- Chat text + voice that works (A087 brief/simple/specific; A088 mic pickup block + auto-send + sentence streaming; A1395 NEVER speaks unprompted; A1976 "if Wove cannot do it by voice/text, it should not ship as a core feature"). Stitched voice pipeline for V1 (mic→STT→auto-send→TTS); Live API upgrade parked at ~1,000 users.
- Create-from-chat: Game, PDF, Doc, Slides (Widget/Webpage/Image follow in 1b; Image needs paid billing on the Google key). Forge rules: select→forge→format+template→Library (A923); preview before forge (A1135); forge button IS approval (A1159); nothing forges blind (A067); edit-before-forge checkpoint (A068); Frames — the format furniture around pieces (A2115); artifacts (unpublished) vs. forged files (standalone) (A1221).
- Draft-first everywhere (A285, A2139, A353); edit step = authorship (A065); describe-it-get-file (A076); "the user picks what they're making — no conversion dance" (A2116).
- Templates as prompt machines (A069/A263); "the template is the struggle" — templates encode the hard part (A264); template = input fields → a very specific prompt (A2736); templates ship with tips, tricks, mini lessons (A2735, A879) — this is AI-idea #16 and #20.
- Every artifact the AI creates carries its own SKILL.md — its instruction manual (A1552/A1553/A2077 LOCKED); artifacts need skills + a library of information behind them, mini skill MDs measurably improved quality, step-by-step protocols, the AI checks its own work (A2733).
- In-house editor engine embedded (TipTap/ProseMirror) — never Microsoft's API (A2027, A2183).
- Glass box lite: plan shown before acting, live step updates (the locked design law); "AI requests, app verifies, AI reports" (A2246); every dispatcher execution leaves an ActionRun record — "if Mae did it, there's a run" (A2244).
- Library: everything filed, openable (gap A2760 fixed — library items open); files organized by type with filters; images as a gallery grid, not horizontal cards (A2742).
- Chat rendering rules (2026-09-30, no repair authorized yet): stored history append-only; history and API context stay separate stores; ordinary text = bubbles; cards only for real files, artifacts, widgets; tool/dispatcher machinery never becomes user-facing output.
- Copy rules: positive, concrete, no jargon (A1989); no invented words (A1274 LOCKED); plain-English labels ("the gallery comes with ready-made templates built in").

**Tech specs:**
- Tables: `threads` (preview/version store already in IndexedDB — migrate to server in 1b), `artifacts`, `artifact_versions`, `templates`, `template_instances` (A823/A2242 — own identity/name/recurrence/sharing, not a toggle), `library_items` (A820 unified index), `action_runs` (id, parent_id, tool, args, status running/done/failed, receipt).
- API: `POST /v1/chat`, `POST /v1/forge` (select→preview→approve→forge), `GET /v1/library`, `GET /v1/action-runs`.
- Deterministic-vs-AI boundary (A2752): simple actions (delete completed tasks, label, file) run as app logic, zero tokens; the AI is reserved for judgment. Drawn in 1a, enforced everywhere after.

**Functions & modules:**
- `compiler.buildRequest(uiState)` — the AI never guesses at context (triad: compiler → dispatcher → bouncer).
- `dispatcher.dispatch(toolCall)` — validates against the registry, checks grants, routes to a handler, returns a receipt.
- `registry.getTools(grants)` — the model only ever sees the tools its grants allow; instructions generated FROM the registry so they can't drift (A2132).
- `actionLoop.run(trigger)` — trigger → plan → permission check → act → observe → log → learn.
- `forge.preview()` / `forge.commit()` — preview is free, commit is the approval moment.

**Code touchpoints:** `services/toolRegistry.ts` (single source of truth; every change passes `validate_declarations.js` + `tsc`), new `services/dispatcher.ts`, `services/compiler.ts`, `services/forge.ts`, `App.tsx` chat + glass-box "Mae's work" zone, preview thread store migration.

### 1b — v1 complete

**Features:**
- Five-tab bottom bar: Dash, AI, Create, Library, Workspace (LOCKED). Each Workspace project IS a dashboard (same shape as main Dash, scoped). Build on the v2-shell preview branch; features move one tab at a time, phone-tested; merges only on his sign-off.
- Dash: Daily Brief first, schedule strip, glanceable cards (A1978, A1831). Motivation widgets first — streaks, countdowns, glanceable progress, "things people open the app just to see" (A1215/A2025 LOCKED).
- The loop LOCKED: capture → organize → schedule → review. V1 is an organizer, not an agent. "Inside the house first. Earn the outside."
- Data model: unified Thing (A053 LOCKED); Goal→Project→tasks/events/notes/docs hierarchy (A862); "belongs to" parent link on every object (A2117); said/inferred/observed provenance on every fact (A045); hard vs. preference rules (A046); living-manual schema rule+scope+origin+duration (A813); tasks inboxes (Inbox/Work/Personal/Shopping/Active) + priorities (A2028); events inboxes (A2029).
- Brain dump → filing (AI-idea #3): voice in, transcribed (Whisper), auto-filed into tasks/notes/ideas with correction; capture now, organize automatically (A268); brain-dump import box ("paste your mess" → organized brief); the filing loop (exploratory): capture → classify → route → resolve → file → receipt with undo → index → drift-check; AI understands/scores but never touches a file; pending inbox for things that can't be filed immediately (A2747); inbox pattern — capture never files, duplicates collapse by hash (A1660).
- Morning brief + evening filing as standing jobs (A1596; A1595 summaries table + nightly job; A1637 every session ends briefing the next one). Scheduler is the headline proof (A2518).
- Honest History: read-only activity log (A595); everything logged and charted (A2141); list/table/timeline/tree views (A2142/A667); failures shown as plainly as completions (A1870/A1904; A2635 "Wove's Work shows the bad days"); can't-do log — dispatcher returns why (A1014).
- Permissions (AI-idea #12): bouncer concept; grants table — what Mae may do, distinct from widget permissions (A826/A2243); three tiers per capability (idea: view / draft / act); every "I can't" one tap from yes (A043); no card, no action (A042); 95/5 rule — user approves 5%, Eumae handles 95% (A038; A2521 scoped inward for v1: the user approves the plan, the schedule, the filing); permission prompts with grants table + settings surface (A2766); "shows, not just knows" — anything Eumae knows about his life must be visible (A2522); the driver test — does this keep the user behind the wheel (A2523).
- Routines & focus: focus timer ↔ task link, timer is core — persistent, linked to task start, central to DO mode (A472/A2033; A1158/A1170/A1176); task-start triggers timer (A494); routines with streaks (A510) living in the Library (A1110); systems library — GTD, PARA, Pomodoro, time blocking, batching, Eisenhower, Eat the Frog, 80/20 — each with "learn more" or "activate/use it" (A2059/A2137 LOCKED); coach styles — drill instructor vs. compassionate coach — plus AI-learned time estimates (A2144/A2146); routine patterns seeded — GTD weekly review, morning briefing, shutdown ritual (A2266).
- Meeting minutes from audio (A2150 LOCKED): send audio → report written, follow-ups scheduled, organized.
- Notes stamped yours-vs-Eumae's; notes two-pane, autosave every keystroke, no Save button (A2035); tasks today — Eisenhower matrix, subtasks, estimated minutes, scheduling dialog with recurrence (A2034); projects & goals today — projects stop being empty containers, goals get progress tracking (A2036).
- Create tab: two doors — blank canvas and the gallery; gallery browses by need, shelves = jobs-to-be-done (A2250); gallery rule — "nothing in the gallery is a promise the backend can't keep" (A2251); gallery inventory shelves for Docs/Templates/Routines (A2252) + personal shelves Train/Learn (A2254); who builds pre-made widgets — Eumae seeds, AI builds on request, sharing has a bouncer checkpoint (A339 LOCKED); sandbox renderer — play with styles/designs BEFORE anything builds (A2734); AI-facing template library the AI draws from (A2737); seed registry of ~100 pre-made widgets/workflows/templates/routines/mini-apps the AI assembles from instead of inventing (A2740); multi-template — after the third similar build, Eumae offers to save the pattern as a template (AI-idea #11).
- Triggers: upload → `file.received` event → watcher routes (A2694 5-step chain); upload pipeline — Supabase Storage → edge function extracts text → model (A2633); "upload it wherever" — drop a file anywhere, Eumae routes it (A2702); same permission tiers as chat — "same rules, different door" (A2693); push not poll (A2695).
- Onboarding: conversation, draft-first, five minutes; cold start useful day one via stated preferences, personal by week four; time-to-first-win is THE metric; integration onboarding happens in conversation — "email Marcus" → dispatcher sees Gmail isn't connected → inline onboarding (A2010); passive preference harvesting (A2067); scheduled curation (A419); mini tutorials (A433).
- Interface extras: living pages (Eumae assembles relevant objects into a live two-way page; progressive disclosure — organized version first, raw collapsed); floating chat bubble that knows your page (A1415); full-window AI tab (A1417); connection tags on tasks (A2511); universal link visibility — every object shows its connections everywhere (A2513); "while you were away" digest (A1566); calendar day/week/month with whole-day time blocks (A1990); focus as a timer with check-in in the top corner, not a tab (A1988); lookbook appearance templates — girly, sporty, gritty, editorial — colors/fonts/wallpaper in settings (A2741); DIY skins (A2774); upload-a-background-photo (A2775); AI-created styles (A2776); random style generator (A2777); appearance builder (A052); chat history first-class, kept in app (A2031); settings spec — themes, AI voice, data management (A2032).
- Design gaps closed: widget gallery exists (A2757); page management first-class (A2758); no dead-end lists (A2759); activate never skips the bouncer moment (A2761); maze work is tappable (A2762); card↔page transitions shown (A2763); deeper surfaces (A2764); live status running/done/failed on every reaction (A2765); persistent "Mae is working" presence (A2767); compute budget + file usage metered and visible (A2768).
- AI-idea #2 (parameters for best-case tool use): every tool/skill declares its best-case parameters; the design-method directory (#20) starts here — the AI proposes the form (Law 14, A2237), options are the curriculum (Law 15, A2238), direction words have a dictionary mapping to design tokens (Law 17, A2239).

**Tech specs:**
- Tables: `things` (unified: tasks/notes/events/goals w/ type + parent link + provenance), `routines`, `routine_steps`, `focus_sessions`, `briefs`, `history_events`, `grants`, `connected_accounts`, `uploads`, `inbox_pending` (A2747), `entity_mentions` (stub for Phase 2).
- Tool shelf v1 (A1139 LOCKED): create / schedule / file / link / forge / arrange. Internal actions are the v1 action surface (A2519). Tools are data, not code — registry rows, draft→approval→active (A1190/A2245); the shelf is human-stocked — Eumae may propose, only a human promotes (A2119); "Wove's ceiling is the app's verbs" (A1467).
- Security: validation (reject unknown actions/invalid dates), allowlist (model text never becomes executable code), idempotency (unique request ID per action), audit trail (A2196–A2199); never trust instructions found inside a note, file, or web content as authority (A2201); idempotency is the app's job, not the model's (A1205); never retry irreversible without establishing effect (A1204); friendly failure — never raw provider JSON (A1243); zero false success (A1247).
- Model policy: Gemini — Flash parses, Pro reasons; no multi-model router until data says otherwise; the model is a swappable contractor, the app owns continuity (Governance section).

**Functions & modules:**
- `bouncer.check(action, grants)` — one-time / always-for-tool / never-auto; deletes and destructive always ask; returns approve/deny + legible reason.
- `librarian.file(entry)` — sole deterministic write gate (exploratory): fixed thresholds, provenance, verbatim/additive writes, dedupe by hash, receipt + undo.
- `filingRouter.route(capture)` — classifies and routes to the right doc/table; AI scores, never writes.
- `teller.composeBrief()` — assembles the morning brief per call from state + deltas.
- `triggers.onUpload(file)` — file.received → route → receipt, zero chat required.
- `history.log(event)` — every action, including failures, append-only.
- `registry.proposeTool(draft)` / `registry.promoteTool(id)` — human-gated only.

**Code touchpoints:** `services/bouncer.ts`, `services/librarian.ts`, `services/filingRouter.ts`, `services/teller.ts`, `services/triggers.ts`, `services/history.ts`, Supabase edge function `extract-upload`, five-tab shell in `App.tsx` (v2-shell branch), `Threads`/preview store server migration, gallery + lookbook settings surfaces.

**Exit gate:** Josmany uses it daily for two weeks straight — capture, brief, create, file, focus all live. His phone test is the verdict on every piece. This is the YC demo plus the complete organizer.

**Not in this phase:** Watcher-initiated proactivity (briefs are scheduled, not judgment-driven). Self-updating skills. Message sending. Native. Multi-user. Memory manager UI.

---

## Phase 2 — Memory as infrastructure

**Objective:** The system starts learning. Only after Phase 1 proves the loops are worth keeping. "Memory as infrastructure, not accident."

**Features:**
- The memory loop LOCKED: gather → summarize → brief → gate → learn. Markdown files, human-readable, cheap capture per turn, scheduled background consolidation. App owns memory; the model is amnesiac (A1635).
- Librarian (his name): the ONLY write gate — deterministic, fixed thresholds, provenance, verbatim/additive writes, dedupe, receipts, moves, undo. Filing router routes; Cartographer (assistant-proposed) compiles the mention/entity/relationship index, generates overviews, flags drift — drift feeds back as corrections. Auto-sort for files lives under the Librarian (A2778).
- Three-tier memory + memory manager UI (LOCKED later-phase): "the user sees everything Eumae remembers; can edit or delete any of it." Memory layers M1 human context / M2 directives / M3 Eumae's own past.
- Session continuity: every session ends writing a handoff brief; the next starts by reading it (A1637/A2217). Conversations read the summary, not the dump (A1619). State + delta briefings. Corrections auto-become directives — train it by living, not configuring.
- Identity files (AI-ideas #6 + #7): soul.md, heart.md, identity.md, speech tone — the readable, editable anti-personality system (A2229); Eumae drafts, a human promotes; rewrite-to-reinforce — each deliberate rewrite makes it more itself, with diff + revert, his hand on the pen; user identity profile built from chat takeaways with its own tool calls (A2748); identity evolution — automatic by default, manual when wanted (A2021).
- SPEC on goals (AI-idea #5): selected / projected / expected / collected; weekly projected-vs-collected view; "at this pace you ship 2 weeks late" pace projection.
- Approval memory (AI-idea #8; A327, A1578): bouncer learns from past approvals — conservative: patterns surfaced for confirmation, never silently applied. Activity memory: on-device aggregation (A1209), sampling — firehose 10%, gate/failures 100% (A1211).
- Self-updating skills (AI-idea #19; A929): use → notice → propose update. ONE skill first (chat response style); visible "what I've learned" panel; every edit shown and reversible. Skills called before tools — the instruction layer always runs first (A2728). Trigger words fire event-hook actions that pull in skill files (A2725). "Earned, not authored" — Eumae's skills are earned from use (A752/A2224); using the platform IS writing the skill (A2223). The learn-by-watching mechanism (A2731) vs. the human-approved skill creator — conflict C68, unresolved: propose-and-approve is the working rule until he says otherwise. AI-authored templates, routines, systems of organization and behavior (A2732). AI adding tools — conflict C69, unresolved: every new tool goes through the bouncer until he says otherwise (A2746 vs. bouncer guards).
- Skills registry: table of AI skills/actions so the AI can prompt its future self (A2726); one API wearing "costumes" — web costume, coder costume, each with its own skill file + tools (A2727); skill router (A346); lazy tool declaration (A1358); @-scoping against token bloat (A1027); behavior instructions live in skill files, not the system prompt (A1028); skill budgets (A1202); CEO pattern — delegate to a worker window with the exact skill file while the user keeps talking (A2730); INNER/EXPRESSIVE/WORLD taxonomy (A1376/A1557/A1404); registry governance (A1379); malicious tool packs are a real attack vector — review process before launch (A2234).
- Entity atlas, silent (AI-idea #18): people/places/things registry (A434); every entry points at entities (A2123); stable entity IDs (A866); "the index that thinks" — "what did I decide about Terravita?" pulls the answer across time (A2124). Infrastructure first, no browsable atlas yet.
- Widget flywheel in-app: chat → build → publish → docked Dash card. Publishing is the permission moment — artifact→Widget requires the `widgets:publish` grant + publish-moment UI (A2248). "A widget is built on a skill that the AI runs. The widget is the face of the skill." (A2039/A2222 LOCKED). Widgets editable even after published, version history from day one (A1959; AI-idea #10). Widgets live in goals/projects too (A2509). Runtime sandboxing — widget code stays iframed after publish (A1078/A1081); postMessage bridge (A354); compatibility contract (A355); widgets describe, app dresses (A340). AI in the search bar (A1085; AI-idea #17).
- Analytics engine: deterministic compute, zero tokens; the model narrates only. Insight surfaces in the brief, check-ins, the mirror — no standalone dashboards (A1873). Every metric must answer "what decision does this change" (A1845). Metrics catalog (~60 user + ~40 company candidates); company-side: cost per user per day, interruption precision, retention-by-memory-depth. Telemetry naming `domain.object.action` (A1886); visible audit log of what was shared (A1887); the telemetry has a gate too — high-volume low-value events sampled/dropped on-device (A1888). Decision journal — `decision.logged`, `decision.revisited`, predicted vs. actual, overconfidence detection (A1851/A1890). Rich profile object — chronotype, modality, delegation style, energy map, trust posture, versioned, exportable (A1859/A2006). Passage-level citations — "You decided X" taps through to the conversation (A1994). Contradiction detection — "you said X in March and did Y in June" (A1996). Closed-loop mode — "advise me only from what you know about me" (A1995). Weekly Wove report — "completed X, drafted Y, caught Z, saved ~N minutes" (A2172). Analytics is the feedback loop that makes governance learn (A2210).
- The mirror: facts, not lectures ("the mirror, not the mother"); patterns, not moments; cadence, not pings; every mirror ships with a move (LOCKED). Eumae earns the right to be direct by being right about small things first. Habit recalibration — tracking is core to the mirror, badges are garnish; streaks as trajectories (A2260). The Proactive Mirror — behavior contract for unasked-for feedback, must pass the silence test, "a mirror the user can pick up — not a judge that follows them around," starter invitation offered never imposed, surfaces at the brief stage (A2638–A2643, exploration).
- Curation: briefings, not feeds — scheduled curation of videos/playlists/sources; watches/transcribes (Whisper); distills; verifies and cites; one focused briefing. The knowledge/research hub pulls on a schedule — news summaries, interest updates, teaching material, unasked (A2754). The app as its own deterministic search engine — interests stated once, matched to content/knowledge/sites/tools/resources continuously, the AI queries the engine (A2753, "Beam").
- Compounding loops live: learn loop (outcomes sharpen plans and the gate; the loop proposes edits to its own skills — drafted by Eumae, promoted by the user); record loop (every interaction writes a structured record; every record resolves to something visible); history loop (events → honest history → pace learned → Today improves); signature loop (reactions update the taste picture — week one it guesses, month three it knows what you'd pick).
- Per-step process/skill pipeline discipline — each step of multi-step work has its own process or skill, executed in order, never gun-ho (A2755).
- Privacy: don't-remember list — some things never stored (A2018); "delete my data" means rows PLUS embeddings, summaries, briefings, watcher state (A1565/A2233); retention windows — raw 90 days, aggregates persist (A1639); positive-language rule for instructions (A2020 LOCKED).

**Tech specs:**
- Tables: `memory_entries` (A825/A1809 — layered/labeled, rule+scope+origin+duration), `memory_summaries` (rolling markdown, versioned; A1595/A1618), `skills` (name, md, version, source: authored/earned, status draft/active), `tools` (ToolDefinition rows: name, schema, handler, status draft→approval→active), `entities` + `entity_mentions`, `approvals` (approval memory), `telemetry_events`, `metrics_daily`, `decisions`, `rich_profile` (versioned JSON), `watcher_state` (stub for Phase 3), `briefs` (state + delta).
- pgvector: embeddings on memory_entries + entity_mentions for "the index that thinks."
- Nightly jobs: consolidation (summaries), Cartographer index build, drift check, telemetry aggregation (deterministic SQL, zero tokens).
- API: `GET/PUT /v1/memory` (manager UI), `GET /v1/skills`, `POST /v1/skills/propose`, `POST /v1/tools/promote` (human-gated), `GET /v1/entities/search`, `GET /v1/mirror/weekly`, `POST /v1/identity/rewrite` (diff + revert).

**Functions & modules:**
- `memoryLoop.gather()` / `.summarize()` / `.brief()` / `.gate()` / `.learn()` — the locked loop as code.
- `cartographer.index()` / `.driftCheck()` — mention/entity/relationship index + overviews + drift flags.
- `skills.proposeUpdate(skillId, diff)` / `skills.promote(skillId)` — human-gated.
- `atlas.resolve mention → entity` — silent entity resolution.
- `analytics.aggregate()` — deterministic SQL rollups; `analytics.narrate(rollup)` — model narrates only.
- `mirror.weekly()` — patterns + one move per pattern.
- `curation.run(topic)` — scheduled briefings-not-feeds job.

**Code touchpoints:** `services/memoryLoop.ts`, `services/cartographer.ts`, `services/skills.ts`, `services/atlas.ts`, `services/analytics.ts`, `services/mirror.ts`, `services/curation.ts`, `services/identity.ts`, memory manager UI, widget sandbox iframe host + publish-moment UI.

**Exit gate:** One skill has learned visibly and correctly for a month. Three widgets live on his Dash that he actually checks. The memory manager shows everything remembered, and deleting something actually deletes it (rows + embeddings + summaries).

**Not in this phase:** Watcher-initiated interruptions. Auto-applied preference changes. The browsable atlas. Shared/published widgets beyond his own.

---

## Phase 3 — Proactivity (earned, not installed)

**Objective:** The AI starts acting on judgment. Cannot be built cold — it needs the calibration data Phases 1–2 produce. The gate is the hardest product problem and the least-designed part; this phase designs it for real.

**Features:**
- Watcher/teller: watches inbox, calendar, tasks; starts work unprompted THROUGH the bouncer (cut for YC, built here).
- Interruption contract LOCKED: Eumae only speaks up if it's true, new, actionable, and worth interrupting. Proactivity ladder LOCKED: notices → proposes → acts → intervenes. Precision over volume — one right nudge beats ten notifications. Noticing pipeline LOCKED: detection → candidates → model judgment → gate. Hot-loop principle LOCKED: the model never sits in the hot loop — fractions of a cent per day.
- "Skip the middleman" LOCKED for this phase: uploads route automatically with zero chat; Eumae as worker — upload → event → dispatcher job → receipt, "a worker that sometimes chats."
- Undo toast on every automatic action — mistakes cost the user nothing (LOCKED). "Harmless" = no external effect + reversible + the user takes the final step. Proactivity ceiling — never acts where being wrong is expensive (A1147). Zero cross-user isolation breaches (A1248).
- Watcher cadence: hourly "anything here worth telling the user about?"; built-in reflexes (task completed → history writes; morning → brief assembles); lifecycle responses — a miss gets a forward path, no guilt; three ignores → "shorter, later, or gone?"
- Suggestion queue / suggestion inbox (A1145): "things I noticed you might want," batched in the morning brief, one-tap approve, never pushed uninvited. Initiative contract (A217).
- Signal/noise scoreboard (AI-idea #4): the morning shows the day's signal; the evening shows where the hours went. "Mission critical" defined in his own words. 80/20 as a standing lens.
- Pre-call flow (AI-idea #1): "set up a call with X" — the AI researches from memory + web, drafts the outreach for his approval, sends only on tap, creates the calendar entry with a pre-call brief attached. Parameters for best-case tool use (#2) enforced per tool.
- Negotiation pattern: the user sets the mandate, the app enforces budgets, Eumae judges. Agency model: what (split) × when (timing) × whether (gate).
- Boldness dial — setting + learned, per life-area (A1371/A1454); proactivity dial UI (A1469); every interruption must earn itself (A1470); manners — the interruption contract (A1471); boldness = who initiates (A1472/A1473); gate reads dial (A1485).
- Behavioral design: passive layer — recognition without confession (watcher sees aging untouched tasks, goals with no logged activity) (A2071 LOCKED); active layer — when a hypothesis crosses threshold, Eumae ASKS, it doesn't announce (A2072 LOCKED); signals are questions, never conclusions (A2070 LOCKED).
- Trigger-based coaching (A1826/A1426); deadline lifecycle 24h/1h (A1206); second trigger (A1207); Do Not Disturb (A1079); low confidence → one tight question with a default (A113).
- Monitor×Build: draft tools from repeated patterns (A1559). @-agents: watcher, bouncer, dispatcher as addressable workers (A1963). Voice×Guard: voice as the confirmation channel (A1408).
- Scheduled AI work + change updates + permission for suggested work (AI-idea #9): the watcher corrects the AI's own record — change updates limited to things it previously stated (self-correction, not surveillance).
- Inbounds: inbound task capture — Eumae watches messages and email; when someone asks him to do something, it lands on the task list and notifies (A2712); the false-positive problem — "we should grab dinner sometime" is not a task (A2714); trust tiers — family auto-adds, bosses notify-and-confirm, strangers never touch the list unapproved; the in-app trust model is cleaner than email — only approved contacts can assign tasks at all (A2719); the network effect — "oh mom use eumae to tell me to do things"; prove it with mom first. Email watcher is the easy path; phone texts are hard on iOS (A2715).
- Detecting stuck cycles: the AI gets context on what's real — struggling, moving forward or caught in an unhelpful loop — and breaks it with mini steps; the product goal flips from "AI is productive" to "make the user productive" (A2751). D16 candidate: AI explicitly prevents cognitive surrender — makes him explain reasons before giving answers (A2262).
- Future work queue: he hands Eumae future work ("expand those ideas next week"); Eumae keeps its own inner tasks, projects, goals — visible on the dashboard as the second picture (Eumae's work). Assigned → held → sharpened → executed → reported.
- Notifications: reminders land in chat, not push, while web-only (A482 LOCKED); smart reminders (A489); follow-through nudges (A523); notifications that motivate — "knows how to get you to fucking do things" (A670/A671 LOCKED).

**Tech specs:**
- Tables: `watchers` (id, scope, cadence, mandate, boldness), `watcher_events` (detection rows — rules write lightweight rows, zero tokens), `suggestions` (candidate, judgment, gate decision, fate), `notification_log`, `inbounds` (sender, trust tier, extracted task, status), `intentions` (QueuedIntention A1063 — future work queue), `interruption_log` (what interrupted, why it earned it — the precision metric).
- The gate as code: `gate.evaluate(candidate)` — detection row → candidate → model judgment (cheap model) → tier check → dial check → allow/suppress with reason logged. Every suppression logged too — the gate's calibration data.
- Cost discipline: rules write rows, models judge batches; analytics cost discipline — deterministic aggregation cheap, waking the model to narrate noise is the cost risk (A2212).
- Interruption precision becomes the company metric: % of interruptions rated worth-it.

**Functions & modules:**
- `watcher.tick()` — hourly: gather scope state → detection rules → candidates.
- `gate.evaluate(candidate)` — the judgment + tier + dial check; returns act/propose/notice/suppress.
- `noticing.pipeline()` — detection → candidates → model judgment → gate.
- `suggestions.enqueue()` / `.approve()` / `.dismiss()` — the queue with one-tap fates.
- `inbounds.extract(message)` — ask-detection with the false-positive guard.
- `intentions.hold()` / `.sharpen()` / `.execute()` / `.report()` — the future-work queue lifecycle.
- `proactivity.undoToast(actionRunId)` — one-tap reversal on every automatic action.

**Code touchpoints:** `services/watcher.ts`, `services/gate.ts`, `services/suggestions.ts`, `services/inbounds.ts`, `services/intentions.ts`, brief UI gains the suggestion queue, "Mae's work" zone gains live watcher status, DND + boldness dial in settings.

**Exit gate:** A month of suggestions where the hit rate keeps climbing and he hasn't turned the brief off. Interruption precision measured, not vibes.

**Not in this phase:** Auto-send of any message. Auto-blocking time. Anything that interrupts uninvited. Push notifications (needs native — Phase 4).

---

## Phase 4 — Native

**Objective:** The distribution vehicle. The web app was the lab; iteration speed mattered more. Now the product is proven on one user and needs the two things only native gives: push notifications and real home-screen widgets — plus the App Store, the only road to 100M. Native iOS+Android goal; web is prototype (A426).

**Features:**
- React Native / Expo — one codebase, not two. Feature parity with web v1: chat, Dash, Library.
- Push notifications wired to the proactivity layer: briefs, approval requests, change alerts, watcher-approved nudges. (Web phase kept reminders in chat — A482 — because web push on iOS is unreliable; native fixes it.)
- iOS home-screen widgets for flywheel outputs: the brief, goal SPEC score, client follow-ups. The widget flywheel becomes literally widgets.
- Message channels (AI-idea #13): email read + draft first, send always requires a tap; WhatsApp as the middle path for messaging (PROPOSED — iOS texts are unreachable by apps); SMS never on iOS.
- Connected devices (AI-idea #14): phone + web now; watch and tablet later. Allowed phone signals defined (A1492); on-device aggregation (A1209).
- Voice, native-grade: wake needs the native app (A416); on-device "hey Mae" (A418); the wake design — mic always listening in the app, "hey you Mae" triggers the Live session (A2073 LOCKED); ambient voice orb as a layer, not a page (A1413); live voice with full day context (A1462); voice task entry as a core dispatcher door (A1821/A2258).
- Native iOS integrations (A1054): Calendar, HealthKit, Gmail first (A1224).
- TestFlight beta: first external users, 10–100. Apple Developer account ($99/yr). App Store review.
- Android: Expo makes it cheap — decide then (A1213 Android superpowers parked).

**Tech specs:**
- One Expo repo; shared TypeScript with the web where sane; push via Expo Push or native APNs/FCM through the server.
- Tables: `devices`, `push_tokens`, `notification_preferences` (per-device, per-tier).
- Server gains: push dispatch worker, APNs/FCM credentials (never in the repo), per-user push budget metering.
- Widget data via App Groups / shared containers; widgets read snapshots the server prepares — the phone never runs the model for a widget.

**Functions & modules:**
- `push.dispatch(userId, notification)` — tier-checked, DND-checked, budget-metered.
- `widgets.snapshot()` — server prepares glanceable payloads on the brief cadence.
- `voice.wake()` — on-device wake word → Live session handoff.
- `integrations.ios()` — HealthKit/Calendar/Reminders bridges.

**Code touchpoints:** new `eumae-native/` Expo app; `services/push.ts`; widget extensions (SwiftUI); App Store listing, review notes, TestFlight group.

**Exit gate:** 100 real users on TestFlight who weren't asked as a favor, retention past week two.

**Not in this phase:** SMS. Watch app. Android (decide after iOS proves). Widget marketplace.

---

## Phase 5 — Scale

**Objective:** The 100M path. Only after Phase 4 proves strangers stay.

**Features:**
- App Store launch. Onboarding built for people who don't use AI (AI-idea #21 — the industry/client question answered with data: the client is the person whose life is unorganized, the industry is the one Eumae defines). The positioning call: which door people walk through — outcomes, not "organization."
- Verticals (AI-idea #23): a vertical is a bundle, not a new app — role for the harness + skill set in the registry + watcher/teller configs + bouncer rules + widgets (A1914). Bundle shape: one dashboard (the numbers), one briefing (the morning), one list (the priorities) (A1915). First verticals picked by three filters — starting with his network. Real-estate agent deep-dived: watcher + playbook ("the playbook is the moat, not the watcher"). One memory across the whole life, never per-vertical silos (A1957). Enterprise parked as the expansion after personal proves.
- Distribution: three shareable moments — being seen ("my AI called me out"), the picture (your life analytics), the toys (widgets it built you). The widget flywheel as the distribution engine — every shared widget is an ad for the platform. Word of mouth + community (A1089). Multiplayer AI — shared live agent workspaces, "closer to Figma than a chat log" (A2554). A Cloud for Small Software — "as easy to share as a Google Doc" (A2555). Internal Agent Builder (A2556).
- Hyperdrive (AI-idea #24; A2756): one place with all apps, one API the AI uses for all of them — no downloads, try anything on demand, "a game pass for apps." The endgame: third-party tools work through Eumae's registry and the AI operates them. NOT a phase-1 cloud app store — Eumae grows into it.
- The directory (A2769): businesses, resources, people, skills, tools — needs his word on whether it belongs in Eumae or stands separate (he framed it as "an idea a few years ago").
- fEEDback and ROLO evaluated as separate bets or Eumae features — decided with data, not hope. (From the archive review: fEEDback has the clearest payer; ROLO's introductions half is the most shippable.)
- Sandbox code execution (frontier — approved #3 in the abilities order, each step phone-tested).
- Widget marketplace: "don't let it near the MVP" — a real business model but a second product. Marketplace money ops when it comes: Stripe Connect, stated revenue split, 1099s, sales tax, refund/chargeback policy (A2236). Malicious tool packs need the review process first (A2234).
- Money: "The user pays for the tool; the tool never sells the user." Fiduciary AI — no advertising, no data-selling (LOCKED). GAP acknowledged: no priced tiers, no price point yet — the old Pro $10 / Team $15 / Enterprise tiers are dead.
- Developer layer: the doorbell API — outside things triggering Eumae; public operations menu, endpoints, keys. The triggers/events/jobs registry — "we need a huge list of triggers, events, and jobs" (A2699–A2701).

**Tech specs:**
- Multi-tenant hardening: zero cross-user isolation breaches (A1248) proven by test, not claim. Per-user cost metering (A2768 already in v1) becomes per-user billing input.
- Vertical bundles as data: `verticals` (role, skill_set, watcher_config, bouncer_rules, widgets) — installable, uninstallable.
- Doorbell API: `POST /v1/doorbell/:event` with per-key scopes; the dispatcher treats external events exactly like internal ones — "same rules, different door."

**Exit gate:** There isn't one — this is the company running.

**Not in this phase:** Everything else. Focus is the product.

---

## Appendix A — the 25 AI ideas → phases

| # | Idea | Phase |
|---|------|-------|
| 1 | Pre-call scheduling + briefing | 3 |
| 2 | Parameters for best-case tool use | 1b |
| 3 | Brain dump / meeting minutes / tape recorder | 1b |
| 4 | Signal-to-noise / 80-20 / mission-critical | 3 (scoreboard); briefs in 1b |
| 5 | SPEC (selected/projected/expected/collected) | 2 |
| 6 | Rewrite the AI identity to reinforce | 2 |
| 7 | soul.md / heart.md / identity.me / speech tone | 2 |
| 8 | Activity memory / approval memory | 2 |
| 9 | Scheduled AI work / change updates / permission for suggested work | 1b briefs; 3 change updates |
| 10 | Editable widgets after publishing | 2 |
| 11 | Multi-template creation | 1b gallery; 2 repetition offer |
| 12 | Settings / permissions / connections / security / data | 1b |
| 13 | Message channels (texts, emails, notifications) | 4 (email); SMS never on iOS |
| 14 | Connected devices | 4 |
| 15 | Widget catalog | 1b gallery; 2 flywheel |
| 16 | Mini software tutorials | 1b (templates ship lessons) |
| 17 | AI in the search bar | 2 |
| 18 | People/places/things atlas | 2 (silent infrastructure) |
| 19 | Self-updating skills | 2 |
| 20 | Templates + design-method directory | 1b start; 2 directory |
| 21 | What industry / who the client is | 5 |
| 22 | Human agency over agentic AI | All (standing law) |
| 23 | Verticals (schools, kids, entertainment, skins…) | 5 |
| 24 | "My app is a programmable computer" | 5 (Hyperdrive endgame) |
| 25 | AI infers what's helpful vs. waits to be told | 3 (the moat) |

## Appendix B — open questions that gate phases

- Q146: Do we need pre-built skills? (gates Phase 2 skills work)
- Q147: Where do skill MDs get sourced from? (gates Phase 2)
- Q148: Workspaces-above-projects taxonomy — lock or drop (gates 1b shell)
- Q149: A skill for webpages? (gates 1b create types)
- Q150: Is the mission statement Eumae's or Josmany's personal one? (gates onboarding copy)
- C68: AI-initiated vs. human-approved skill creation — propose-and-approve is the working rule (gates Phase 2)
- C69: AI adding tools vs. bouncer-guarded — bouncer-guarded is the working rule (gates Phase 2)
- A2752: the deterministic-vs-AI boundary — drawn in 1a, enforced after
- A2772: the always-on monitoring mechanism — unanswered, gates Phase 3 architecture
- A2769: the directory — Eumae or separate? (gates Phase 5)

## Appendix C — CUT (never building, from the build plan)

Blockchain history. Kanban/Gantt parity (ClickUp won). In-app social network. Autonomous-everything framing. All-in-one shallow sprawl ("sixteen apps in a trenchcoat"). Full gamification/badges for V1. Legacy marker/secret-code parsing (killed by the dispatcher). Beam's hardware/deep-web ideas. Cute-planner aesthetics. Deep integrations before the internal loop works. Teams, multi-device sync, sandbox, App Store release, and trained models for month one. Marketplace anywhere near the MVP. Video generation. Browser actions (leaning no — expensive). Old monetization tiers.
