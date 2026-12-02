Agent: Cline (VS Code coding agent, Claude-based)
Date: 2026-12-01
Sources: my own sessions with Josmany, 2026-10-05 to 10-15 (mockup fallout, voice, forwarded audits), 2026-10-29 to 11-06 (repo reads, STANDARD, guest mode, Classroom/Guild spec), 2026-11-24 to 11-26 (the moat talk, the doctrine pass), plus his "Everything Left to Build" PDF dated 2026-10-29.

## 1. What it is meant to become

The steadiest thing he says, in many words across two months: Eumae is an AI you work *inside*, not a chat you visit. His test is always whether the AI can leave something **persistent and real** — a course, a lesson, a document — that lives in the app and can be worked on there, instead of being generated on the fly and lost.

His clearest line on the moat, 2026-11-24: *"i dont want things to be mere modes but for ai ot generate a persistant course... hence why i need tools for users to go out of chat but stay in my app to work to edit so i want to have the whole microsfot office or google studio or apple apps inside my app so people can also do real work"*.

On shape he moves: 2026-10-29 it is a *"home screen of aps for better nav"*; by 2026-11-24 the grid is only a *"menu for some of my things"* and the office-inside takes its place.

Who for: never pinned. Not only him (*"im not worried about making it good for me"*), aiming at YC, and the UI must beat the incumbents (*"my ui must be dope unique easy nicer than the bgi boys"*).

## 2. Goals and direction

Direct and dated:

- **2026-10-10** — *"a professional enterprise level application... to compete with other frontier AI models applications. I need to build a harness, a memory system and many other back end things as well as all the pages and the buttons"*. Same day: *"im scattered dont know wht to keep distill or delete"*, and the shape, in his words: *"the ai office users office but not as a floor plan but mission control and living surface"*.
- **2026-10-29** — a demo deadline, and tone: *"not over friendly or complicated unrelated info but be on point smart useful on task direct"*.
- **2026-11-01** — his order: *"finihs the look and function of pages classroom and guild and then upadte the tools ai can use and then add database and a guest login"*.
- **2026-11-02** — the Classroom spec, the only place he describes a finished thing: lessons *"built lessons with real content, stored in the course, read in an in-class lesson page — not everything routing to Chat, not made up on the fly"*; the AI *"fills a real course in Classroom — not an improvised project somewhere else"*; the education harness *"can come later"*.
- **2026-11-26** — objects not modes, memory readable, *"useful with the AI switched off"*.

Rejected, with reasons: the mockup as law (*"the mockup isnt law just visual guidance"*, 10-10); robot TTS (*"never use robot voice for any reason ever"*, 10-09); Library's extra sidebar (*"useless"*, 10-14); big front-door buttons (11-02); another AI's redesign (*"i dnt really love the design more than what i already have on github"*, 11-06).

Inferred, not said: he judges the app by opening Vercel on his phone and feeling it. "Works when he taps it" is therefore a requirement, not vanity — and it's why the demo kept failing.

## 3. How to get there

1. **One object made real.** A course survives reload, appears on a second device, its lessons live apart from chat, a lesson page reads. True when he can do it without me.
2. **He can edit what the AI made.** Lesson body, sheet, deck — nothing the AI produces is something he can't fix by hand.
3. **The AI can act on all of it.** Classroom, Flows, Guild, Settings — through the same door a hand uses.
4. **The harness makes a course in one go.** *"i need o ake a strong harness that can actualy make a whole course that works in one go"*. True when one sentence produces a course he'd keep.
5. **Memory, then initiative.** Memory read, shown, deletable; then suggestions, receipts, work while closed.

## 4. What matters most right now

Classroom as real storage, then the lesson editor — his 2026-11-02 spec is the only finished thing he has described, and today a course is a file body he can't teach from. Second, the action layer (`src/eumae/`): his moat sentence is about *tools*, not screens. Third, guest mode; he asked how to *"make it so users can already be on gues when they open the app"* and there is still no sign-in page.

Can wait: the home grid, storefront/sell, widget publishing, video kinds, outside integrations, evals.

## 5. My design ideas (mine, not his)

- **One action layer, two callers.** Every screen acts through actions; the AI calls the same ones. A screen that can't be driven by an action isn't finished. This is "office inside my app" without building Office five times.
- **Three editors over the stores the tools write.** No second store — the drift between a course file and a course's lessons is the feeling he calls fake.
- **Classroom as the harness's first slice:** course → unit → lesson → items, progress, quizzes. Prove the loop once, repeat for Studio.
- **Desk as a query over artifacts**, not a launcher — he asked for initiative, never a feed.
- **Memory as documents read server-side**, visible and deletable, never a hidden profile.

Tradeoffs: registry-first slows new pages; editors delay new content kinds; guest-first clashes with sync, so "this device only" must become a visible state.

## 6. Decisions: keep and cut

**Keep:** Console's row language and dash look for Classroom/Guild (11-02); Digest and courses; Guild as groups with a pinned note, view/can-edit, join requests; plan card with Undo; Wove-style voice.
**Cut:** mockup as law; Library sidebar; modes; big-button front doors; robot voice.
**Defer:** education harness (*"can come later"*), storefront/sell, widget publishing, video kinds, outside integrations.
**Mine:** wedge = people who outgrew their tools (needs no diagnosis); sign-in only when sync is on, guest as a labeled state; keep the grid as a menu rather than killing it.

## 7. Risks and open questions

- **Two demos, no product.** Days from a demo twice (10-29, 11-02: *"i cant use this shit for the demo"*); both times surface grew, the loop didn't close.
- **Moat by accretion.** "Office inside" is a decade; the defensible version is narrow — persistent course, editable, one harness that makes it.
- **Agents have diverged.** Other AIs pushed work he doesn't recognise (11-02: *"i dont know which to kep from it"*). Five opinions merging into one repo is a real risk.

[NEEDS JOSMANY] The wedge. Guest or sign-in first. Grid as menu or dropped. Classroom or Guild as the demo. Does memory have to be visible to users, or only real.

## 8. Next steps

1. **One course end to end** — his own 11-02 spec, and the demo he still doesn't have.
2. **Ship the lesson editor** — otherwise step 1 recreates the 10-05 complaint exactly.
3. **Write the wedge in one sentence** — Guild, office, grid and tone all change on the answer.
