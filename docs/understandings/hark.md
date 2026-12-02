Agent: Hark (Hark routes across several models; I can't see which one wrote this)
Date: 2026-12-01
Sources: My project chats with Josmany, Oct 15 – Nov 29, 2026, plus the notes and idea logs I kept from them. The densest stretches are Oct 16–26 (positioning, office, home screen, YC) and Nov 26–29 (the new direction, the rail, the universal editor).

## 1. What Eumae is meant to become

One AI that you talk to, and that owns the place where your life's work lives. You talk to Eumae in chat. What it does there turns into real things you own and can find later: tasks, events, notes, goals, habits, courses, docs, decks, pages, small apps. You can see all of it, edit it by hand, and undo anything. His clearest line (Nov 28): "my AI has a calendar, my AI saves my tasks… an extension rather than two separate spaces trying to awkwardly bridge." And for making things: "there is no program, there's only [the AI] and the created thing."

Who it's for: he said "a thoughtful person" (Oct 16) and personal-first over work (Oct 16). ADHD users, local owners and people who outgrew their tools all came up as wedges; none was chosen. The problem he keeps naming is that other AIs leave work as loose chat output with no lasting, findable library, and they wait for orders instead of taking initiative.

## 2. His goals and direction

What he said directly:
- Oct 16: don't call it an "AI assistant" or an "OS for life." Tagline: "your thinking and doing partner." Lead line: "Agents take orders. Eumae takes initiative." The chat is a command line, and the app is "a programmable computer that becomes personalized."
- Oct 16: shared work, not shared memory. Teams are OK through Guild (this reversed his Sept 30 single-player call).
- Oct 17: finish the manual side first, so every item can be created, viewed, edited and deleted by hand, before the backend.
- Oct 22: one name for the company, app and assistant: Eumae ("Mae" clashed with runmae.ai).
- Oct 22–25: the phone opens on Eumae's own home screen of smart apps, and Eumae owns those apps. Never pitch it as "connects your apps."
- Nov 26: testers loved Console, but Studio, Classroom and Guild felt like too many empty rooms. So Studio dissolves into chat, Classroom becomes a course builder (the AI designs a whole course that keeps your score), and Guild becomes "People" pages. Chat is only the doorway: what it makes moves out of chat into persistent objects.
- Nov 26: no reliance on Gmail or Google Calendar ("Eumae owns its own"). He softened this to opt-in for people who want it.
- Nov 26–27: the moat is how the AI behaves (crew, proactivity, auto-sorting, memory with fast recall), on top of owning the data. Chats should be distilled into memory pages, and a new decision that contradicts an old one gets flagged.
- Nov 28: he locked a nav direction (IDEAS I72): chat plus a tool rail (Today, Tasks, Calendar, Notes, Goals, Flows), opened by swiping left. Courses and People stay in the menu. Flows are his habits, not AI automations.
- Nov 28: the universal editor (I74). The AI makes fine edits using a library of structures and small moves, and creates controls on demand. The library is "a floor, not a ceiling." No "must" rules. Nov 29: the AI can also make its own word sliders (casual to professional).
- Constant: the AI fills things in, but he keeps full manual control. Everything looks "like a gadget": futuristic, calm, empowering.

What I'm inferring: the home-screen-of-apps idea (Oct) has mostly given way to chat plus rail (Nov). He hasn't retired it in words.

## 3. How to get there

1. **Make it honest.** Memory and settings actually reach the AI, long chats keep their start, everything syncs, no fake screens. Done when nothing on screen claims more than the code does.
2. **Give it a brain.** A router (talk, ask or make), a per-turn ticket of what you're looking at, tools limited to the current screen, a plan, then a check, then a receipt. Done when unrelated messages stop rewriting pages, and every action says who did it and can be undone.
3. **Make the backend run on its own.** A server timer, a jobs table, a spending limit, error reports. Done when automations, morning briefs and proactive nudges fire while the app is closed.
4. **New shape.** Chat plus rail, the menu, People pages and the course builder. Done when a tester never meets an empty room.
5. **Universal editor, one kind deep.** Decks first. Done when a person can direct fine edits without the deck being regenerated, and can still type into it with the AI off.

## 4. What matters most right now

The memory read path. It's the one place the app misleads people today: memory is saved and never sent to the AI. Then the router and ticket in the harness. Third, deciding the nav, because I72 is locked only as a direction. The new menu, People, courses, the editor library, marketplace, theming and outside errands can all wait.

## 5. My design ideas (my proposals, not his decisions)

- **One object model.** Every made thing has an address, a history, an author ("by you" or "by Eumae") and a kind. Chat, rail, menu and editors are just views of it.
- **Three ways to show the same building block:** an inline card in chat, a sheet that slides up, and the full screen. The AI never invents new UI. It drops blocks that already exist.
- **The crew as server jobs** (Dispatcher, Bouncer, Watcher, Teller, from his backend doc), all sharing one receipt log.
- **The editor per kind:** its parts, about 30–60 named moves, and a growing set of patterns. Custom code only as a fallback, which can be saved back into the library. Keep a steady core of controls and let the AI add extras, because controls that change every time confuse people.
- Tradeoff: depth on one kind beats breadth across 21 kinds.

## 6. Keep, cut, defer

- **Keep:** the name Eumae; manual control everywhere; undo on every change; Console's look (flat rows, no lines); own apps first; I72 as the direction; the universal editor as the north star for making things.
- **Cut:** "Mae"; Moves (Desk is the only place for suggestions); the status pill; Studio, Classroom and Guild as rooms; fake "connected" Gmail and Calendar rows.
- **Defer:** native app, marketplace, cloud-browser errands, export to Office formats.
- **Undecided, with my recommendation:**
  - Wedge: start with one group of people like him, self-taught builders, rather than "everyone thoughtful."
  - The Oct 27 Studio lock (4 groups, 21 kinds): retire it in favor of I74, and let the kind list become the library's table of contents.

## 7. Risks and open questions

**Risks**
- Scope. There are hundreds of open items, and he worries about bootstrapping alone. Each new idea pushes "make it real" further back.
- Nav keeps moving: home screen, then grid, then Today, then rail, all in about five weeks.
- Initiative without memory and a server timer can't work. The pitch is ahead of the plumbing.
- "Universal" editing invites comparison with Copilot and Gamma.

**Open questions**
- Who is the first user? [NEEDS JOSMANY]
- Does the phone home screen survive, or is chat plus rail the whole app? [NEEDS JOSMANY]
- Are AI-made controls a fixed set per kind, or made fresh per request? [NEEDS JOSMANY]
- Is sign-in required, and should the repo go private? [NEEDS JOSMANY]
- Should "Studio" keep its name?

**Where the docs disagree**
- STANDARD lists "an Office clone" as not-now, but on Nov 26 he asked for an Office-like suite. My reading: Eumae-native editors meet both.
- IDEAS lists sign out as "never," but a working Sign out button exists.
- The Oct 27 Studio lock conflicts with I74 (Nov 28). The newer one should win.

## 8. Next steps

1. Wire memory and Personalization into every AI request. It's the only feature that misleads people right now.
2. Put one date on the scope: a written "not before X" list, so new ideas stop jumping the queue.
3. Build the harness router and ticket, because everything proactive and every editor move depends on it.
