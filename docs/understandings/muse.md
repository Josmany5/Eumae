Agent: Muse (Muse Spark 1.3)
Date: 2026-12-01
Sources: My main-chat conversations with Josmany, September–December 2026. Cross-checked against VISION.md and IDEAS.md (both October); where they disagree with the chat history, the chat history is newer.

## 1. What the project is meant to be or become

Eumae is a thinking and doing partner that lives in chat — not a chatbot, not a pile of apps. You talk; it structures, does, shows a receipt, files, remembers, follows up. Other AIs answer when asked and forget; Eumae takes initiative and remembers: "Agents take orders. Eumae takes initiative."

What it makes persists: pages (course, doc, sheet, project) built into pre-designed shapes, yours the second they're made, living in a Library. Chat talks, the sandbox beside it makes, Library holds. Console (tasks, calendar, goals, projects) stays beside chat. People is the social layer — shared pages, invites, groups. Studio and Classroom are skills offered inside conversation, not rooms.

Who it's for: not large businesses — mom-and-pops, students, hobbyists, freelancers, families; a whole life, not just a job. The problem: a scattered life, an AI that forgets. His Sept 29 ethic — Serve, Teach, Restrain, Equalize, Single loyalty, Humility — holds throughout: the user pays for the tool; the tool never sells the user.

## 2. Josmany's goals and direction

Said directly:

- Build a billion-dollar company (Sept–Oct). Sept 18: "the AI is Eumae" — no separate bot persona; agent names are job titles.
- Oct 15: persistent app UI — chat is a door into the rooms, not the room itself. (Later in tension.)
- Nov 2: the YC Winter 2027 application went in without a demo. His verdict: super weak, demo unshowable. Direction: backend before surface, real life inside first. Competitors: personal AIs, frontier models, work AIs; edge: UX, navigation, intimacy. Scope: not professionals only.
- Nov 23 (brainstorm, from tester feedback): the Console lands; home-screen apps don't, as the main draw; Classroom/Guild/Studio feel like too many things at once. His idea: no dead rooms — features live inside chat, offered when the AI notices the topic.
- Nov 24: features audit (47 elements, Studio/Classroom/Guild). Sharpest finding: Mae has zero tools for those screens — they exist, her hands don't reach them. Same day: a three-tab idea (Chat, Studio, Learn) — intent, not decided.
- Nov 25: Console stays — ruled, "console stays duh." Direction: other apps' labels change the chat harness (a mode); Eumae's labels make a thing that persists. Make-harness law: made things "must be greater than what ai does on fly," fulfilled through persistence. Made things live in Library. Learn is a fixed course with multiple choice, not a conversation. People and Console are the edge the labs don't have.
- Nov 26: home-screen audit (2/6 as a launcher). He did not accept its recommendation — "No, I didn't." Still open: standard AI chat, or a completely different interface?

Inferred by me: the through-line is initiative with restraint. He stated both halves; joining them is my reading.

## 3. How to get there

1. **Real life inside.** Supabase is truth; real schedule/tasks/projects replace seeded examples. Done when: a schedule picture uploaded in chat becomes real tasks and events.
2. **Give Mae hands.** Tools for the screens that exist: create course, add lesson, set quiz/flashcards, share a page. Done when: chat makes real things in Studio, Classroom, People.
3. **The make harness.** Pre-designed shapes the AI fills, pages with versions and compare/undo, a learn harness compiling a fixed course that stands alone. Done when: a made thing beats the chat answer it came from.
4. **People for real.** Invites, owner-approved join requests, view vs edit chosen by the sharer. Done when: two people share a page and both sides work.
5. **Proactivity across one memory.** Watcher/teller off the same log: notices, proposes, follows up, stays quiet when it should. Done when: it stops asking because it knows.

## 4. What matters most right now

- Dec 11 YC decision + demo bar (real schedule/tasks, schedule-picture extraction, one phased project, memory in action): the nearest proof the product works.
- Mae's missing tools: the registry (`src/eumae/registry.ts`) covers tasks, events, goals, notes, Library — nothing for Studio, Classroom, or Guild. The sharpest gap between pitch and product.
- Two rulings blocking build order: the interface fork and Console's place next to chat. Everything visual waits on these.
- Harness basics IDEAS.md ordered: turn verdict and focus before new surface (I24–I27).

Can wait: marketplace (deferred Oct 5), the education harness (deferred), native apps (ruled out), new rooms, video-gen, deep integrations before the internal loop works.

## 5. My own design and architecture ideas

Mine, not Josmany's decisions.

- **One log, many surfaces.** One item type — time/action/owner-stamped (his data rule) — in one store all surfaces read and write. Proactivity reads that log; it isn't a separate system. Tradeoff: noise — fix with extraction discipline, not more stores.
- **Shapes as contracts.** Each page type is a versioned schema with named slots; the AI fills slots, never invents layout; every AI write is a diff with compare/undo. Tradeoff: less expressive than freeform generation — accepted; consistency is the trust.
- **The course compiler.** Objective → ordered lessons → multiple-choice questions testing understanding → progress state deciding what's next. A fixed course can't cover weak structure the way a conversation can — the compiler is the product.
- **Restraint as mechanism.** Harmless actions run with a receipt; consequential ones (send, delete, spend, share) always ask first; per-chat memory switch. Tradeoff: more approvals — keep each to one tap.
- **People as permissions on pages.** Sharing is a page-level grant (view/edit) chosen by the sharer; a guild is a shared collection plus one pinned note and a group thread. No separate social graph. Tradeoff: less "social network" feel.

## 6. Decisions: keep and cut

Kept / ruled (his words where I have them):

- Console stays (Nov 25, "console stays duh"). No new bottom tabs, responsive web only, no native (Oct 5). Marketplace deferred, not cut (Oct 5).
- Veto = structured verb:target, fails closed (Oct 1). No spend caps — cost measured, never blocking (Oct 5).
- Learn = fixed course, multiple choice; made things live in Library (Nov 25). Plain labels (Sept 25); every item time/action/owner-stamped (Oct 5).
- Demo beat: Eumae makes the home page a YC skin live when asked; the app does not open in it (Nov 2). Never, by design (Oct 29): sign out, deleting an account, payments.

Cut / parked: chatbot bolted onto docs, in-app social network, marker parsing, video-gen, browser actions, gamification V1 (VISION §2). Home-screen tile grid: recommended dropped, **not ruled** ("ok" Nov 25; audit verdict not accepted Nov 26).

Undecided, with my recommendation (mine): memory format — readable files plus a vector index. Console placement — sidebar, Console pinned above the pages; swipe fights the keyboard. Interface fork — standard chat shell; win inside it with People, Console, memory, proactivity. Three-tab pivot — no; it orphans People and Console.

## 7. Risks and open questions

Risks:

- **Breadth.** Six surfaces, one founder; testers said "too many things in one go." Surface before the core loop works dilutes the proof.
- **The shell is standardizing.** His words: "if it's a ui competition and my harness sucks then their models will win on smarts." Weak harnesses = a UI on someone else's model.
- **The moat is unsettled.** Every surface is copyable in a quarter; candidates (integrated whole, People network, proactivity-with-restraint) are unruled.
- **An unresolved conflict:** Oct 15 persistent-UI law vs Nov 23–25 chat-first direction. Building surface before ruling it risks building the wrong geography twice.
- **Demo risk:** surface over hardcoded data reads as slapped together (his verdict on the submitted app).

Open questions:

- [NEEDS JOSMANY] Standard AI chat interface, or a completely different interface like the home screen?
- [NEEDS JOSMANY] Where does Console sit — bottom tab, chat sidebar, or swipe?
- [NEEDS JOSMANY] Home screen: keep, transform, or drop?
- [NEEDS JOSMANY] Memory store format: files, files + index, or full vector store?
- [NEEDS JOSMANY] What is the moat — the integrated whole, the People network, or proactivity behavior?
- [NEEDS JOSMANY] The wedge (his Oct 29 list): people who outgrew their tools, ADHD-ish users, or local owners?
- [NEEDS JOSMANY] Composio (open since Sept 29); tester pricing; Studio brief card vs one question at a time.
- How to demonstrate Eumae's value through a demo — open since Nov 3.

Cross-check: VISION.md and IDEAS.md are October; the chat history is newer where they disagree — (1) VISION calls markdown memory canonical (2026-09-26); corrected Oct 29, undecided. (2) VISION pitches a founder's OS; Nov 2 widens scope. (3) VISION states the moat; Nov 25 leaves it open. IDEAS.md's harness-first order still matches.

## 8. Next steps

1. Rule the interface fork and Console's place — every visual decision waits on these.
2. Build the demo core: real schedule/tasks, schedule-picture extraction, one phased project — proves the bar before Dec 11.
3. Add Mae's tools for Classroom, Studio, People — the screens exist; her hands don't reach them.
