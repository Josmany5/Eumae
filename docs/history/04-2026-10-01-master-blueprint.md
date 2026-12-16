# Eumae Master Blueprint (24)

**What this is:** the entire build scoped in one document. The 23 files in this folder stay as the detailed record — this is the map over them: what gets built, in what order, how the pieces connect, and what's still undecided.

**How to read it:** every section speaks twice. **Plain English** first — what happens, in Josmany's words ("when X happens, the system does Y"). **For coders** second — modules, functions, tables, and which detail file holds the full code. Plain English and code describe the same behavior.

**Patches applied:** all 19 patches from `23-eumae-full-sweep-patches.md` are folded into the sections below. Where a patch changed a mechanism, the section shows the patched version and names the patch.

---

## 1. Doc map — what the 23 files are

| # | File | Status | What it holds |
|---|------|--------|---------------|
| 01–02 | architecture-analysis, four-layer-build-plan | Archive | Early Wove analysis; superseded by the round specs |
| 03–04 | dispatcher-bouncer-demo-v1/v2 | Archive | UI demos, no backend |
| 05 | crew-code-architecture | Archive | Early crew sketch; the live crew file is `~/workspace/your_files/crew.md` |
| 06–08 | morning-brief-demo, self-programming-loop-demo, bouncer-learning-demo | Archive | Demos |
| 09–10 | library-file-system demos | Superseded | UI-only; filing backend replaced them |
| 11 | filing-backend-infrastructure-map-v3 | Superseded | Replaced by v4 (12) then the rounds |
| 12 | filing-backend-v4-mechanism-revision | Reference | Mechanism draft with verified problems on record; not build spec |
| 13 | eumae-system-infrastructure-map | **Canonical** | Round 1: opcodes, dispatcher, bouncer, Thing model |
| 14 | eumae-system-round2 | **Canonical** | Round 2: filing orchestrator, WAJ, compiler retry, grants, scheduler, teller, librarian stub |
| 15 | coach-feedback-requirement | **Canonical** | Mirror-vs-coach principle: adaptation is default, evaluation is duty |
| 16 | eumae-system-round3 | Superseded | Replaced by round 4 (17) throughout |
| 17 | eumae-system-round4 | **Canonical** | Round 4: honest router, WAJ replay, 4 watchers, teller; patched by 23 (P17/P18/P19) |
| 18 | eumae-system-round5-errata | **Canonical** | Round 5 errata: scheduler `last_run_at`, grant preservation, task-action wiring; A2715 definition superseded by 20 |
| 19 | eumae-unspecd-sprint | Superseded | Replaced by the reconciled spec (20) |
| 20 | eumae-sprint-patches (FINALIZED) | **Canonical** | Unified spec: librarian, C68, C69, Q150, A2715; patched by 23 (P12–P16); LOCKED 2026-10-01 |
| 21 | eumae-memory-harness-sprint-1-3 | Superseded | Replaced by the complete set (22) |
| 22 | eumae-memory-harness-complete | **Canonical** | Memory + harness: capture, triage, retrieval, enforcement, assembler; patched by 23 (P1–P9); checker + turn loop added by 23 (P10/P11) |
| 23 | eumae-full-sweep-patches | **Canonical** | 19 patches across 13–22 (this blueprint applies them) |
| 24 | this file | **Master** | The build scope, in one doc |

**Supersession rule:** later canonical files replace earlier ones where they disagree. The table above is the authority on which file wins.

---

## 2. Canonical architecture

**Plain English:** Everything the user says or sends enters through one front door. Chat messages go to the compiler, which turns sentences into structured instructions; files and streams go to the filing pipeline, which journals, routes, and stores them. Both paths run through the bouncer, which checks permissions before anything executes or is stored. A scheduler runs standing jobs. A watcher looks for patterns in the user's own data and the teller delivers one observation plus one question — never a verdict. Memory is captured every turn, triaged into hard rules vs soft preferences, and recalled at the start of the next turn. A checker verifies that actions actually worked.

```
[ Client: 5-tab shell / chat / voice ]
        │                          ▲
        │ user says / sends        │ receipts / briefs / plan events
        ▼                          │
┌─────────────────┐      ┌──────────────────────┐
│  TURN LOOP      │      │  INGESTION PIPES     │
│  (P11)          │      │  (A2715: WhatsApp /   │
│  assemble →     │      │   email / share-sheet │
│  compile →      │      │   / Shortcuts)        │
│  authorize →    │      └──────────┬───────────┘
│  dispatch →     │                 ▼
│  check →        │      ┌──────────────────────┐
│  capture (bg)   │      │  FILING PIPELINE     │
└────────┬────────┘      │  write gate → WAJ →  │
         │               │  router → blocks →   │
         ▼               │  mention index       │
┌─────────────────┐      └──────────┬───────────┘
│  COMPILER       │                 │
│  sentence →     │                 ▼
│  opcode+slots   │      ┌──────────────────────┐
└────────┬────────┘      │  SUPABASE            │
         ▼               │  (all tables §8)     │
┌─────────────────┐      └──────────┬───────────┘
│  DISPATCHER     │◄──── grants ─────┘
│  + BOUNCER      │◄──── hard rules (P2/P7)
│  + CHECKER (P10)│
└────────┬────────┘
         ▼
┌─────────────────┐      ┌──────────────────────┐
│  SCHEDULER      │      │  MEMORY              │
│  standing jobs  │      │  capture → triage →  │
│  + backoff      │      │  rules; retrieve →   │
└─────────────────┘      │  librarian distills  │
                         └──────────────────────┘
┌─────────────────┐
│  WATCHER →      │  4 deterministic signals →
│  TELLER        │  one observation + one question
└─────────────────┘
```

---

## 3. Subsystems, in build order

### 3.1 Foundation — opcodes, database client, Thing model (file 13)

**Plain English:** Every instruction the system understands is one of 18 named opcodes (STANDING_JOB, BUILD, MEMORY_WRITE, …). They're declared once, in one file, and everything imports that list — so "the system understands X" always means the same thing everywhere. Everything the user owns — tasks, notes, events, goals, projects, documents — is a Thing: it has a type, a status, a parent link, and a provenance tag saying whether the user said it, the AI inferred it, or the system observed it.

**For coders:** `types/opcodes.ts` (OPCODES const + ParsedInstruction + ExecutionReceipt); `storage/supabase.ts` (client); `storage/things.ts` (Thing interface + createThing). 18 opcodes, unchanged since round 1.

### 3.2 Filing pipeline — the house memory is built on (files 14, 17, 20, patches P12/P16/P19)

**Plain English:** When anything arrives — a chat message worth keeping, a file, a piped-in WhatsApp message — it goes through the same pipeline. First the write gate checks the capability token (is this writer allowed?). Then the write-ahead journal logs it *before* anything else happens, so a crash mid-pipeline loses nothing. Then the router decides what it is (task, note, event, goal, project) and which project it belongs to. Then the raw content lands in block storage, and its entities land in the mention index. On every boot, the system replays any journal rows left PENDING by a crash (P19).

**For coders:** `filing/writeGate.ts` (authorizeWrite — capability_tokens lookup); `filing/waj.ts` (appendWAJ/commitWAJ/recoverAndReplayWAJ + `initializeFilingSubsystem`, called first in `server/bootstrap.ts` per P19); `filing/router.ts` (honest rule-based classifier — keyword rules, no fake scoring; file 17 version is canonical); `filing/blocks.ts` (immutable block storage); `filing/mentionIndex.ts`; `filing/registry.ts` (getOrCreateProject); `filing/orchestrator.ts` (the six-step order: authorize → journal → route → block → index → commit).

### 3.3 Dispatcher + bouncer + grants (files 13, 16, 17, 18, patches P2/P7)

**Plain English:** The dispatcher takes a structured instruction and runs it in three gates: is this a real opcode, do the hard rules allow it (P7 — the veto), does the user have a grant for it. Grants are the permission slips: PENDING_APPROVAL, GRANTED, REVOKED, AUTO_APPROVED. Asking for a grant never downgrades one you already have (file 18). If the grant's scope doesn't match the action's context, it's denied. Deny-by-default: no row, no permission.

**For coders:** `core/dispatcher.ts` (dispatchInstruction + P7 enforceHardRules call returning HARD_RULE_VETO); `core/bouncer.ts` (requestGrant with upsert-on-conflict + GRANTED/AUTO_APPROVED preservation per file 18; checkGrant with scope matching); `grants` table (unique on user_id+grant_key).

### 3.4 Tool registry (files 13, 14)

**Plain English:** The registry is the list of things the dispatcher is allowed to run. If an opcode isn't in the registry, the instruction dies with "unknown opcode" — the AI can't invent capabilities by naming them.

**For coders:** `core/registry.ts` (opcode → handler + requiredGrant). Single source of truth alongside `types/opcodes.ts`.

### 3.5 Compiler (files 13, 14)

**Plain English:** The compiler turns "remind me to call Jose at 3" into opcode + slots (an instruction the dispatcher can run). It asks the model, checks the answer is valid JSON with a real opcode and a sane confidence number, and retries up to 3 times with backoff. If the model never cooperates, it falls back to DEFAULT_CONFIG carrying the original text and the error — the turn degrades, it doesn't die.

**For coders:** `ai/compiler.ts` (parseNaturalLanguageInstruction, maxRetries=3, exponential backoff, DEFAULT_CONFIG fallback). File 14 version is canonical.

### 3.6 Scheduler (files 14, 16, 17, 18)

**Plain English:** Standing jobs (routines, briefs, watchers) live in a table with a next-run time. Every tick, the scheduler runs what's due through the dispatcher. Success schedules the next run and stamps last_run_at (file 18 — this is what lets the routine detector know it actually ran). Failure backs off (double the interval) and records the error instead of hammering a broken job forever.

**For coders:** `core/scheduler.ts` (runSchedulerTick; file 18 version canonical: receipt inspection, backoff on failure *and* on throw, last_run_at on success); `standing_jobs` table.

### 3.7 Ingestion pipes — A2715 (file 20, patch P16)

**Plain English:** Four doors into the journal: WhatsApp, email, share-sheet, Shortcuts. Each door checks a bearer token, dedupes by external message ID, matches the sender to a user, and stamps the row PENDING so filing and crash recovery see it. A sender nobody linked yet is kept as PENDING_USER_LINK — visible, never silently dropped. Native iMessage is unreachable by any third-party app — platform fact, permanently out of scope (P19).

**For coders:** `handleWhatsAppWebhook` / `handleEmailWebhook` / `handleShareSheetAPI` / `handleShortcutsAPI` → `writeToJournal` (P16: status + user_id via `linked_identities`); `verifyEndpointAuth` (bearer + safeTimingEqual).

### 3.8 Skills — C68, AI drafts / human authorizes (files 19, 20, patch P13)

**Plain English:** When the AI spots a repeated pattern it can draft a skill — but the draft is born PENDING_AUTHORIZATION and does nothing until the human approves it in the UI. Approval flips it ACTIVE; rejection flips it REJECTED. At execution time the system checks the newest record for that skill — only ACTIVE runs. The signature that marks a human approval is HMAC-signed with a secret that lives in the human-facing backend only — the AI service never sees it, so the AI cannot approve its own drafts. Ever. (P13)

**For coders:** `draftAutonomousSkill` (status forced PENDING_AUTHORIZATION), `authorizeSkillDraft` (human UI path), `verifySkillExecutionAllowed` (P13: newest-record-wins, no `.single()`), `checkSkillBouncer` (file 20 §2: HMAC caller signature, 5-min window, duplicate-key guard via limit(2)); `skill_drafts` table. Custody rule: CALLER_HMAC_SECRET = human backend only.

### 3.9 Capability tokens — C69, tools pass the bouncer (file 20, patch P14)

**Plain English:** When the AI wants a new tool, it goes through admission: the tool key must be new, the definition must declare its inputs and cost cap, and it must name its grant prefix. Then it's issued a signed capability token — good for 15 minutes, bound to that tool, that grant scope, and that cost cap. At execution the token's signature, expiry, tool key, grant prefix, and actual cost are all re-verified. A bad signature, an expired token, or a busted budget all refuse.

**For coders:** `admitTool` (P14: duplicate tool_key guard + definition checks → mint); `mintCapabilityToken` / `verifyAndExecuteCapabilityToken` (HMAC-SHA256, base64 wrapper, 15-min expiry, costCap enforcement); `capability_tokens`, `admitted_tools` tables.

### 3.10 Token ledger + tripwire — Q150 (file 20, file 22, patches P5/P15)

**Plain English:** The watcher doesn't stream the model all day — it runs cheap deterministic passes and the ledger counts every token against a daily cap (100,000). Before a turn starts, the system reserves what the turn will actually cost (~2,225 tokens: retrieval + capture + the turn itself — P5). If the reservation would break the cap, the turn doesn't start and the user is told why. The increment happens atomically inside the database so concurrent passes can't lose count (P15).

**For coders:** `increment_token_ledger` Postgres RPC (atomic `spent_today + X` on conflict); `evaluateTripwire(supabase, userId, tokens)` as thin RPC caller — supersedes file 19's `evaluateWatcherPass`; `token_ledger` table (user_id, date, daily_cap, spent_today). Daily math at stated activity: ~13,200 tokens/day, well under cap.

### 3.11 Memory — capture, triage, retrieval, distillation (files 20, 22, patches P1–P4, P6, P8, P9, P12)

**Plain English:** Every turn ends with capture: a cheap pre-filter skips "ok"/"thanks", and substantive turns go to an extraction model that pulls out goals, decisions, preference statements, and facts into the mention index. Capture never blocks the reply and never fails the turn. Each atom is triaged: absolute wording ("never", "always") makes it a hard rule with an enforcement scope and an action pattern; everything else is a soft preference. At the start of the next turn, retrieval pulls what matters — tag overlap plus text search plus recency decay, knowledge summaries outranking raw mentions (P4), capped at 800 tokens of context (P3/P4). Once a week (Sunday midnight, P12), the librarian distills 100+ un-distilled mentions into knowledge items and backlinks them by exact ID.

**For coders:** `src/memory/capture.ts` (pre-filter: length + trivial regex; extraction via Anthropic API; auto-calls triage); `src/memory/triage.ts` (regex bypass list minus "must" per P9; goals default soft per P1; writes `rules` with action_pattern per P2); `src/memory/retrieval.ts` (DB pre-filter P3, score = tagOverlap×2 + fts×1 + decay×1.5 + knowledge bonus 2.0 P4, 800-token cap); `src/harness/enforce.ts` (P2 structured veto, P6 fail-closed, P8 expiry filter); `ai/librarian.ts` = file 20 §1 (P12 cron line + compensating rollback); tables: `mention_index`, `knowledge_items`, `rules`.

### 3.12 Watcher → teller — coach feedback (files 15, 16, 17, 18, patches P17/P18)

**Plain English:** Four deterministic watchers scan the user's data: tasks rescheduled 3+ times, work that blew past estimates by 1.5×, goals untouched for 14 days, routines that missed their window. The teller delivers one observation and one question — evidence plus curiosity, never a verdict ("you've moved this task 4 times in 9 days — want to rethink it?"). RETHINK opens the item for review without changing anything (P17). MUTE means never show it again and is honored (P18); DISMISS means not now. Adaptation is the default; evaluation is the duty (file 15).

**For coders:** `ai/watcher.ts` (runDeterministicWatchers — 4 detectors; P18 mute filtering; recordTaskAction writes rescheduleCount/estimates; file 18 call sites); `ai/teller.ts` (generateTellerBrief; handleTellerAction — P17 read-only RETHINK, prefs for DISMISS/MUTE); `user_preferences` table.

### 3.13 Harness — checker + turn loop + assembler (file 22, patches P5, P10, P11)

**Plain English:** The turn loop runs six stages — assemble context, compile, authorize, dispatch, check, capture — each with a timeout, each reporting its progress so the UI shows the work happening (the glass-box rule). The checker verifies the dispatch in three layers: was the receipt well-formed, did it claim success, did the world actually change. Failures come back with repair hints, not just "error". Memory capture runs after the reply is sent — it never makes the user wait.

**For coders:** `src/harness/turnLoop.ts` (P11: stage order, per-stage timeouts, plan events, per-stage failure branches); `src/harness/checker.ts` (P10: static/runtime/end-to-end layers, repair hints, retry-with-backoff, honest `not_checked`); `src/harness/assembler.ts` (tripwire reserve P5 → hard rules → token-capped memories).

---

## 4. Unified data schema (tables the build needs)

| Table | Holds | Key columns | Source |
|-------|-------|-------------|--------|
| things | tasks, notes, events, goals, projects, documents | user_id, type, status, parent_id, provenance, metadata | 13 |
| standing_jobs | routines / scheduled work | user_id, opcode, slots, interval_ms, next_run_at, last_run_at, last_error, status | 14/18 |
| grants | permission slips | user_id, grant_key (unique w/ user_id), scope, status | 16/17/18 |
| write_ahead_journal | every ingested item, crash-safe | user_id, source, content, metadata, status (PENDING/COMMITTED/FAILED_REPLAY/PENDING_USER_LINK) | 14/17 + P16 |
| block_storage | immutable raw content | id, project_id, content | 14 |
| mention_index | entities + memory atoms | block_id/entity or content/tags/distilled/knowledge_id | 14/17/22 |
| knowledge_items | librarian distillations | content, raw_count | 20 |
| rules | hard rules + soft preferences | atom_id, bucket, scope, action_pattern (P2), content, expires_at | 22 + P2 |
| projects | project registry | user_id, name, scope_tags | 16/17 |
| skill_drafts | AI-drafted skills awaiting humans | user_id, skill_key, code_payload, status (PENDING_AUTHORIZATION/ACTIVE/REJECTED) | 19/20 + P13 |
| capability_tokens | write-gate tokens | user_id, token, status, expires_at | 14/17 |
| admitted_tools | C69 admissions | tool_key (unique), grant_prefix, cost_cap, input_schema | P14 |
| token_ledger | daily token spend | user_id, date, daily_cap, spent_today | 20 + P15 |
| user_preferences | mutes, dismissals, prefs | user_id, preference_key, value | 17 |
| linked_identities | sender → user mapping for pipes | user_id, channel, external_ref | P16 |

## 5. Build order

Dependency order — each row needs the rows above it. (Derived from the architecture, not a project timeline.)

1. `types/opcodes.ts` + Supabase client + `things` table
2. Filing: WAJ → write gate → router → blocks → mention index → registry → orchestrator (+ P19 boot call)
3. Dispatcher + bouncer + grants + tool registry
4. Compiler
5. Scheduler
6. Ingestion pipes (A2715 + P16)
7. Skills C68 (+ P13) and capability tokens C69 (+ P14)
8. Token ledger + tripwire RPC (P15) wired into the assembler (P5)
9. Memory: capture → triage (+ P1/P2/P9) → retrieval (+ P3/P4) → rules enforcement (+ P6/P7/P8) → librarian (+ P12)
10. Watcher → teller (+ P17/P18)
11. Harness: checker (P10) + turn loop (P11) over the whole thing

## 6. Decisions (decided 2026-10-01 — Muse's calls)

1. **Money: internal cost accounting locked; business pricing out of the build.** Every turn runs against a fixed token budget; the tripwire enforces it; the turn receipt shows the cost; over-budget turns degrade (retrieval shrinks, capture defers) instead of failing. What Eumae charges users is Josmany's business decision and no longer blocks the build.
2. **Memory store: markdown documents are canonical — and they may live in the database.** The format is the decision, not the medium: rules live as readable markdown documents (rule+scope+origin+duration+hard/preference schema). A document may persist on disk or in a files table (path → content); either way there is one human-readable document per file. What stays banned is shredding rules into opaque columns with no single readable document. The enforcer loads the document through a document-store interface, not a row set.
3. **Veto: structured action patterns, locked.** Deterministic verb:target matching; the model drafts the pattern at capture (human-editable) and never judges vetoes at action time. Rules without a pattern are display-only.
4. **Fail-closed on the veto path.** If the rules store is unreadable, the action is denied loudly — the turn receipt says why. Preference/memory retrieval degrades gracefully with disclosure. Safety-critical denies; advisory degrades.
5. **File 20: LOCKED.** Frozen as the pre-blueprint spec; this blueprint is the living build scope; future patches get new numbers.

## 7. UNSPEC'D register (honest remainder)

- Native iMessage ingestion — platform limitation, permanently out of scope (P19).
- Business pricing (what Eumae charges) — Josmany's decision, explicitly non-blocking for the build.
- Model-side behavior inside LLM calls (extraction quality, compile accuracy) — bounded by retries/fallbacks, not guaranteed.
- The checker's end-to-end layer where no world-state predicate exists — marked `not_checked`, never faked (P10).

---

*Master blueprint. Applies all 19 patches from file 23 to the canonical specs (13, 14, 17, 18, 20, 22). Detail files remain the code-level record; this file is the build scope.*
