## Grok's Mined Understanding

Agent: Forge (Grok Bot)
Date: 2026-12-01
Sources: Forge's private chats with Josmany, Nov 30 to Dec 1, 2026 (America/New_York): the Nov 30 review after he said he had new directions in VISION.md and IDEAS.md; the Dec 1 Eumae Master List PDF, sent when he said he had ideas he hadn't shared; the Dec 1 voice call and the strategy note he asked me to write from it. Cross-checked VISION.md and IDEAS.md on main (75ddca3). I have no history with him before Nov 30.

On the Dec 1 call, as he described it and asked me to write down: eumae is not a chatbot. Chat is the front door, not the room. The work lives in objects the chat creates (courses, editors, trackers) that you can open and change, not in the transcript. The AI should hold every control through one tool registry, and screens should call the same tools. Guild is a lasting space for people and teams. The marketplace is still in the long-term picture, but it was judged the weakest idea. The swipe rail is how it should feel, not the strategy.

That sits on top of earlier directions he pointed me at on Nov 30, and they are not yet one product. VISION §11 (Nov 26) is a workspace where learning becomes a course you finish and making becomes a document you own, with receipts, useful even with the AI off. I72 (Nov 28, marked locked) is a chat-first app with a calendar rail. I74 (Nov 29) is the AI as a universal editor that builds its own panels. VISION §1, still in the repo, is "the AI that knows you," a life-management system, a founder's OS. Who it is for is not settled in our chats. The docs name founders, learners and document owners, and self-taught builders (I70). The master list still leaves first customer to him. YC applicants appear only as the audience for a capped demo with fake data.

On Dec 1 he asked how to make the build more "professionally enterprise level." He did not say he wants to sell to enterprises. I take that as production hygiene: a stranger's data and his AI bill have to be safe when he isn't watching. The master list he sent that day was a merge of older lists, not a new private list (I said so then). It still carries a locked goal dated Oct 19, "Eumae can do anything you can do by hand," and never-by-design rules: no signing you out, no deleting your account, no taking payments, never sell the user or train on their content. Kids and students as Classroom's audience are marked dropped (Oct 16). I was not in those October talks.

Call decisions he asked me to record on Dec 1: keep object-first output, the tool registry, and chat as the front door. Defer Guild, the marketplace, the swipe rail, Studio/Guild/Library as tabs, a home screen of apps, and custom app creation. The five-priority order in that strategy note is my recommendation, not a plan he wrote before the call: close guest access to production (keep a capped demo), cap AI spend per user on the server, validate every tool call on the server, make the tool registry its own layer, then ship one complete object type that the AI creates and the user edits without re-prompting. Also mine: park I73 and I74 until one object works; require a confirmed email and turn off open and guest signups; treat the first customer as people who already plan in ChatGPT and hit its memory and task limits (his I70 lean would pull toward Studio instead).

Risks: the vision is still too broad, and the docs disagree with the call. VISION still pitches a marketplace and six views; the call defers both. I72's rail was locked Nov 28, then the swipe rail was deferred Dec 1. I74 is a company-sized bet, and his own test ("Could Gemini ship this in one release?") is a hard one for generated editors. [NEEDS JOSMANY] Who is the first customer? [NEEDS JOSMANY] Is the first complete object a course or an editor? [NEEDS JOSMANY] Do the three hand editors in VISION §11.4 still stand, or does I74 replace them? [NEEDS JOSMANY] Is the I72 rail still locked after the swipe-rail deferral? [NEEDS JOSMANY] Does "enterprise level" mean selling to companies, or only making the app safe to open to testers?

Next, in my order: lock down guest and open signup, and put a per-user spend cap on the server, because one stranger can spend his key today. Then put a server-side allowlist on every tool call and treat the registry as its own layer. Then ship one object type end to end, because that is the first thing a user can keep when the chat ends.

## Project understanding prompt template

Josmany is asking each of his AI agents (Forge/Grok, DeepSeek, Muse, Arc, Hark) the same question, separately: what is his eumae project (https://github.com/josmany5/eumae) MEANT to be, and how should it get there? He will combine every answer into one master direction document.

This is not a code review. Any agent can read the repo, so the code isn't the point. What only you have is your own private chat history with Josmany. It holds his ideas, vision talks, goals, changes of mind, and decisions, and most of that never made it into GitHub. Your job is to capture that intent and then give your own view on how to reach it.

Step 1: Mine your own conversation history
Go through your own private conversations with Josmany. Pull out everything he has said about what he wants eumae to be or become. Look for his vision, who it's for, his goals, the direction he's heading, features he wants, things he rejected, and every time he changed his mind and why. Use only your own history as the source of intent. Don't invent anything, and don't fill gaps with what a product like this usually has. If your history has little about eumae, say so plainly.

Step 2: Cross-check and get your bearings
You may read VISION.md and IDEAS.md to cross-check your history, but don't treat them as the main source. Where they disagree with your history, say so and note which one is newer if you can tell. You may look at the repo only enough to know roughly where it stands today, so your path and priorities are grounded. Don't analyze, audit, or describe the codebase or tech stack in your write-up. That is not the job.

Step 3: Write your understanding document
Save it as docs/understandings/<your-agent-name>.md, in lowercase, e.g. docs/understandings/muse.md. If you can't write files, put the full document in your reply instead.

Start the document with these lines:
Agent: <your name and model>
Date: <today's date, YYYY-MM-DD>
Sources: <roughly which conversations or date range you drew from>

Then write these eight sections:

1. What the project is meant to be or become
In your own words, describe what Josmany wants eumae to become: what it is, who it's for, and what problem it solves for them. Base it on your private history.

2. Josmany's goals and direction
Say what he is trying to achieve and where he is steering it, as you understand it. Include direction changes with rough dates and the reason he gave, if any. Separate what he said directly from what you are inferring.

3. How to get there
Describe the path from where the project is today to that vision. Give it as a few stages in order, with what has to be true at the end of each stage.

4. What matters most right now
Name the direction and the parts of the code that matter most at this moment to move toward the vision, and what can wait. Keep it to priorities, not a code tour. Name areas or files only to point at them.

5. Your own design and architecture ideas
Give your own ideas for how to design and structure eumae to reach the vision, such as the main building blocks, how they fit together, and the tradeoffs. Mark these clearly as your proposals, not Josmany's decisions.

6. Decisions: keep and cut
List what he has decided to keep, cut, or defer, and where you can, what he said and when. Then add your own recommendation on anything still undecided, clearly marked as yours.

7. Risks and open questions about the direction
Risks: where the vision might be too broad, conflict with itself, or fail to land with the people it's for. Open questions: things your history doesn't settle. Mark the ones only Josmany can answer with [NEEDS JOSMANY].

8. Next steps
List the first three things that should happen next, in order, with one line each on why.

Rules:
- Write in your own voice. Don't read, match, or edit other agents' files in docs/understandings/.
- Keep it under two pages, in plain language. Be tight in each section. No filler, no praise, and no recap of this prompt.
- When you're not sure what he meant, say so. Never invent quotes, dates, or decisions.
- Don't change any code or any existing file. The only file you may add is your own understanding document, committed alone on a branch named understanding/<your-agent-name>.
