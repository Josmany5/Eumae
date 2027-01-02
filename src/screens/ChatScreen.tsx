import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { stripLangTags } from '../langDetect';
import Composer from '../components/shell/Composer';
import { Icon } from '../components/shell/icons';
import { useNav } from '../nav';
import { logEv } from '../log';
import { endVoiceReply, feedVoiceReply, speak, startVoiceReply, stopListening } from '../voice';
import { buildRequest, toApiBody } from '../request';
import { findRole } from '../roles';
import { getThread, saveThread, titleFor, type Msg } from '../threads';
import { messagesFor, bootSnapshot, msgId } from '../boot';
import { uploadData } from '../uploads';
import ReplyBody from '../components/ReplyBody';
import { timeLabels } from '../stamp';
import { runEumaeTurn } from '../eumae/loop';
import { planNote, detachFresh, type Plan } from '../eumae/plan';
import { PlanCard, EumaeSteps, hasEumaeSteps } from '../components/PlanCard';
import { setFocus } from '../focus';
import { extractHtml, addFromReply, sandboxContext, openSbx, wantsAThing, thingHint, saidNoHint } from '../sandbox';
import { SbxRow } from '../components/SandboxView';
import { useMedia } from '../useMedia';
import { refreshUsage, usageMeter, usageWarn } from '../usage';

/** History as Eumae should read it: each reply that carried a plan says what
 *  became of it, so she never guesses whether something was made. */
function withPlanNotes(msgs: Msg[]): Msg[] {
  return msgs.map((m) => (m.plan ? { ...m, text: `${m.text}\n\n${planNote(m.plan)}` } : m));
}

/* A photo inside a saved message. The message carries the upload id (§4.15);
 * the bytes are looked up here, at render time. A message saved before the
 * pointer change carries the data URL itself (`url`) and renders straight
 * from it — no migration, no wipe. While the lookup runs, nothing renders:
 * a broken-image icon is worse than a beat of empty. */
function MsgImage({
  label,
  uploadId,
  url,
  onView,
}: {
  label: string;
  uploadId?: string;
  url?: string;
  onView: (url: string, alt: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(url ?? null);
  useEffect(() => {
    if (url) {
      setSrc(url);
      return;
    }
    if (!uploadId) return;
    let live = true;
    uploadData(uploadId).then((u) => {
      if (live && u) setSrc(u);
    });
    return () => {
      live = false;
    };
  }, [uploadId, url]);
  /* The frame renders before the bytes: a reserved box, not nothing. While
     the IndexedDB lookup runs, the thread already holds this message's space
     — the photo fades into place instead of shoving everything down. A
     missing upload (cleared browser data) renders nothing, same as before. */
  if (!src) return <span className="msgAttachHold" aria-hidden="true" />;
  return (
    <button
      className="msgAttachBtn"
      onClick={() => onView(src, label)}
      aria-label={`View ${label} full screen`}
    >
      <img className="msgAttachImg" src={src} alt={label} />
    </button>
  );
}



/* The 100-message window. Long threads used to render every message ever —
   slow mounts, lost place. Now the thread renders the newest 100; older
   history stays in storage and the drawer, and the down-arrow jumps to the
   newest. No day lines, no per-message times: the thread just flows
   (2026-10-13, owner call). Props in, rows out — pure, tested via
   checks/threadwin.mjs. */
/* One row per message — no day rows since 2026-10-13 (owner call: the thread
   just flows). The `kind` tag stays so the window shape is stable. */
export type ThreadRow = { kind: 'msg'; msg: Msg };

const WINDOW_MSGS = 100;

export function threadRows(msgs: Msg[]): { rows: ThreadRow[]; hidden: number } {
  const hidden = Math.max(0, msgs.length - WINDOW_MSGS);
  const windowed = msgs.slice(hidden);
  return { rows: windowed.map((msg) => ({ kind: 'msg' as const, msg })), hidden };
}

/* The smart welcome. A cold empty chat used to say the same line every time;
   this one reads the room: time of day for the greeting, and the person's own
   stuff (threads, uploads, notes) for the line under it. New users get the
   invite; returning ones get continuity ("Welcome back" + where they left
   off, never a lecture). Props in, string out — pure, tested via
   checks/welcome.mjs. Not drawn on the empty chat since Dec 28 (his ask: no
   writing there); kept, tested, for when a greeting comes back. */
export interface WelcomeFacts {
  hour: number;
  threadCount: number;
  lastThreadTitle?: string;
  uploadCount: number;
  noteCount: number;
}

export function welcomeFor(f: WelcomeFacts): { title: string; sub: string } {
  const daypart = f.hour < 5 ? 'Up late' : f.hour < 12 ? 'Good morning' : f.hour < 18 ? 'Good afternoon' : 'Good evening';
  if (f.threadCount === 0 && f.uploadCount === 0 && f.noteCount === 0) {
    return { title: 'What are we doing today?', sub: `${daypart} — ask anything, or tap + to set the chat up.` };
  }
  const bits: string[] = [];
  if (f.lastThreadTitle && f.lastThreadTitle !== 'New chat') bits.push(`last time: ${f.lastThreadTitle}`);
  if (f.uploadCount > 0) bits.push(`${f.uploadCount} file${f.uploadCount === 1 ? '' : 's'} in the Library`);
  if (f.noteCount > 0) bits.push(`${f.noteCount} note${f.noteCount === 1 ? '' : 's'}`);
  const sub = bits.length ? `${daypart} — welcome back${bits.length ? ` (${bits.join(' · ')})` : ''}.` : `${daypart} — welcome back.`;
  return { title: 'What are we doing today?', sub };
}

/* An AI reply is drawn by ReplyBody (src/components/ReplyBody.tsx): markdown
   while it streams, each new word fading in, nothing old re-animating. */

/* Send polish (Dec 28, his pick from /mock-send.html). The new message rises
   from the composer to settle this far under the top bar, on the study's
   spring (ω≈20, no overshoot) written as CSS easing. Older iOS without
   linear() gets the closest cubic. */
const TOP_GAP = 28;
const RISE_MS = 450;
const RISE_EASE = (() => {
  const lin = 'linear(0,.089,.261,.437,.589,.708,.796,.860,.905,.937,.958,.972,.982,.988,.992,.995,1)';
  try {
    return typeof CSS !== 'undefined' && CSS.supports('animation-timing-function', lin) ? lin : 'cubic-bezier(.16,.84,.3,1)';
  } catch {
    return 'cubic-bezier(.16,.84,.3,1)';
  }
})();
function motionReduced(): boolean {
  try {
    if (document.documentElement.dataset.motion === 'reduce') return true;
    return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/* Message IDs come from a counter, not the clock. Two sends in the same
   millisecond used to collide — Date.now() is not an ID. The counter lives
   in boot.ts next to the snapshot; reloads seed it above the highest saved
   ID so they never collide. */
/* The boot snapshot is only good for the first mount after a page load. Chat
   unmounts on every tab switch, and a later mount reading it got the thread as
   it was at boot (often empty), so the next send counted as the first one:
   it retitled the chat and overwrote the stored messages (bug, Oct 19). */
let bootMountUsed = false;
function bootMountMessages(threadId: string | null): Msg[] {
  if (!threadId) return [];
  const snap = bootSnapshot();
  const first = !bootMountUsed;
  bootMountUsed = true;
  if (first && snap && snap.threadId === threadId) return snap.messages;
  return messagesFor(threadId);
}

/** How long a Copy button stays a tick. wove's own 1500ms (1704). */
const COPIED_MS = 1500;

/** Put this text on the clipboard, and say whether it got there.
 *
 *  Two paths, because one is not enough: `navigator.clipboard` needs a secure
 *  context and, on Safari, a live gesture — and a copy button that quietly copies
 *  nothing is worse than no button at all, which is why Copy was left off the row
 *  until now. The second path is wove's own (1703): a scratch textarea, selected,
 *  `execCommand('copy')`. Whatever happens, the answer is returned rather than
 *  assumed, and the caller is the one that decides what to say about a failure. */
async function copyText(raw: string): Promise<boolean> {
  /* Phrase marks (<it>ciao</it>) are for the voice and the highlight, not the copy. */
  const text = stripLangTags(raw);
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* Refused — no secure context, or no permission. The other path, below. */
    }
  }
  try {
    const scratch = document.createElement('textarea');
    scratch.value = text;
    scratch.setAttribute('readonly', '');
    /* Off-screen rather than hidden: a `display:none` textarea cannot be
       selected, and `select()` on one copies nothing. */
    scratch.style.position = 'fixed';
    scratch.style.top = '0';
    scratch.style.opacity = '0';
    document.body.appendChild(scratch);
    scratch.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(scratch);
    return ok;
  } catch {
    return false;
  }
}

/** The thread.
 *
 *  What Eumae is holding is not shown here — it lives in the right panel, which
 *  the rail header and the phone header open. The mockup put that
 *  answer in an `#refs` strip pinned above the input; with a panel to hold it,
 *  a second copy in the composer would just be the same list twice.
 *
 *  Each message keeps the request it was sent with (src/request.ts): built here,
 *  from the turn as it stood, so the settings, the attachments and the text are
 *  frozen together at the moment of sending — and then posted, by the sender
 *  (src/chat.ts), which is the one file that knows the wire.
 *
 *  Two things about the reply are this file's own and not the mockup's:
 *
 *  - The wait is drawn. The mockup puts three dots in the thread while an answer
 *    is on its way (1866) and ours does the same, for the same reason: a request
 *    that is taking ten seconds and a request that silently failed look
 *    identical on an empty screen.
 *  - A reply that did not arrive whole says so, in a sentence under whatever did
 *    arrive (`.bubbleNote`). The mockup replaces the whole bubble with "I could
 *    not reach the AI just now" (1905) and throws away the part that came; a
 *    relay that dies mid-answer has still said something, and dropping it makes
 *    the failure look bigger than it was.
 */
/** Sources, collapsed by default — provenance available, not loud. A quiet pill
 *  with the count; tap to fan out the chips. Title first (what the page calls
 *  itself), domain second (where it lives) — "NIH" reads as a source,
 *  "nih.gov" reads as a URL. */
function SourcesPill({ sources }: { sources: { uri: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sources">
      <button className="sourcesPill" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Sources · {sources.length}
      </button>
      {open && (
        <div className="sourcesChips">
          {sources.map((s) => {
            /* The site, not the search: domain from the page's own URI (what
               the page calls itself lives in s.title already). The favicon
               serves the same domain — never Google's, even though Google did
               the searching. vertexai / google internals never reach here
               (extractSources + cleanGrounding drop them), so no search-path
               link can render. */
            let domain = '';
            try {
              domain = new URL(s.uri).hostname.replace(/^www\./, '');
            } catch {
              /* Non-URL uri — title alone, no icon. */
            }
            return (
              <a key={s.uri} href={s.uri} target="_blank" rel="noreferrer" className="sourceChip">
                {domain ? (
                  <img
                    className="sourceFav"
                    src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                ) : null}
                <span className="sourceText">
                  <span className="sourceTitle">{s.title}</span>
                  {domain && domain !== s.title ? <span className="sourceDomain">{domain}</span> : null}
                </span>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Full-screen image viewer — tap a picture in chat, see it big. Dark backdrop,
 *  × to close, tap outside to close. */
function ImageViewer({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  return (
    <div className="imgViewer" role="dialog" aria-label={alt} onClick={onClose}>
      <button className="imgViewerX" onClick={onClose} aria-label="Close">
        <Icon name="x" />
      </button>
      <img
        className="imgViewerImg"
        src={url}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}

export default function ChatScreen() {
  const { turn, refs, clearRefs, notify, currentThreadId: threadId, threads } = useNav();
  const { openPanel } = useNav();
  const wide = useMedia('(min-width:900px)');
  /* Mount messages come from the same boot that App read: on the boot thread
     the snapshot already holds them (no second storage read, no welcome
     flash, no render-phase setState). On any other thread — impossible on
     mount today since App always boots the open one — fall back to the same
     `messagesFor` every switch uses. The effect below handles *switches*
     only (thread A → thread B), which is what effects are for. */
  const [msgs, setMsgs] = useState<Msg[]>(() => bootMountMessages(threadId));
  const [loadedId, setLoadedId] = useState(threadId);

  /* Replies in flight. A ref rather than state because the only reader is the
     mic's guard, which is called from a speech event and not from a render
     (`VoiceTyping.busy`, voice.ts:55) — and because a counter in state would
     re-render the whole thread on every frame of a stream. */
  const inFlight = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  /* While any reply is arriving, send is Stop. One boolean (changes twice a
     reply), and the controllers that Stop aborts. */
  const [generating, setGenerating] = useState(false);
  const aborters = useRef(new Set<AbortController>());
  const stop = useCallback(() => {
    aborters.current.forEach((a) => a.abort());
  }, []);
  /* The reply that just finished in front of you: its action icons fade in one
     by one. Never set on a load, so old replies just show theirs. */
  const [freshDone, setFreshDone] = useState<number | null>(null);

  /* Pin to top (Dec 28). `pin` is your newest sent message this visit; the
     room under the thread (`.tailRoom`) is just tall enough for it to sit
     TOP_GAP under the top bar, and shrinks as the reply grows (0 once the
     reply fills the screen). `rise` carries what the send measured so the
     layout effect can animate from where things were. */
  const pin = useRef<number | null>(null);
  const rise = useRef<{ id: number; startTop: number | null; anchor: Element | null; a0: number } | null>(null);
  const riseAnims = useRef<Animation[]>([]);
  const roomRef = useRef<HTMLDivElement>(null);
  /** Where the thread's real content ends (the room under it left out). */
  const contentEnd = (el: HTMLElement) => {
    const room = roomRef.current;
    if (!room) return el.scrollHeight;
    return room.offsetTop + (parseFloat(getComputedStyle(el).paddingBottom) || 0);
  };

  /** Size the room for the pinned message; answers the scrollTop that pins
   *  it, or null when nothing is pinned. Offsets (not rects) so a rise in
   *  flight does not skew it; the keyboard's height is counted as screen,
   *  because it is about to go down and the pin must hold when it does. */
  const sizeRoom = useCallback((): number | null => {
    const el = scroller.current;
    const room = roomRef.current;
    if (!el || !room) return null;
    const id = pin.current;
    const node = id != null ? el.querySelector<HTMLElement>(`[data-mid="${id}"]`) : null;
    if (!node) {
      if (room.style.height !== '0px') room.style.height = '0px';
      return null;
    }
    const head = el.closest('.shChat')?.querySelector('.shTop');
    const barB = head ? head.getBoundingClientRect().bottom - el.getBoundingClientRect().top : 0;
    /* Its top in the scroller's content, summed up the offset chain: a
       transformed thread (the rail's shift, a rise in flight) becomes an
       offset parent of its own. */
    let top = 0;
    for (let n: HTMLElement | null = node; n && n !== el; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
    const target = Math.max(0, top - barB - TOP_GAP);
    const vv = window.visualViewport;
    const kbd = vv ? Math.max(0, document.documentElement.clientHeight - vv.height) : 0;
    const closedH = el.clientHeight + (kbd > 120 ? kbd + 40 : 0);
    const cur = room.offsetHeight;
    /* Where the content ends without the room, from offsets too: a thread
       translated mid-rise would inflate scrollHeight. */
    const baseEnd = room.offsetTop + (parseFloat(getComputedStyle(el).paddingBottom) || 0);
    const need = Math.max(0, Math.ceil(target + closedH - baseEnd));
    if (need !== cur) room.style.height = `${need}px`;
    return target;
  }, []);

  /* Whether the newest line is in view. The scroll button answers exactly
     this: shown when you have gone back to read, hidden at the bottom where
     it would cover the reply for no reason. A reader, not a writer — nothing
     here scrolls, it only reports. */
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const markAtBottom = useCallback((v: boolean) => {
    atBottomRef.current = v;
    setAtBottom(v);
  }, []);

  /* One read of the scroller's position: within a line of the floor counts as
     the floor, because sub-pixel rounding otherwise flickers the button on
     phones that land a hair above it. */
  const readBottom = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    markAtBottom(contentEnd(el) - el.scrollTop - el.clientHeight < 24);
  }, [markAtBottom]);

  /* Jumping down is a user act: it re-pins the follow, so the stream resumes
     carrying the view. */
  /* The down arrow must not take the keyboard down (his report, Dec 28): it
     takes the touch itself, like the input bar's buttons, so focus never
     leaves the field, and jumps on touchend. */
  const downRef = useRef<HTMLButtonElement>(null);
  const jumpRef = useRef<() => void>(() => {});
  const jumpToLatest = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    markAtBottom(true);
    /* To the last line, not into the empty room under it (his report, Dec 28:
       it scrolled past the chat, most with the keyboard up, where the room
       also holds the keyboard's height). The pin still wins when the newest
       message is short. */
    const pinTop = sizeRoom();
    const end = contentEnd(el) - el.clientHeight;
    const top = Math.min(el.scrollHeight - el.clientHeight, Math.max(0, end, pinTop ?? 0));
    el.scrollTo({ top, behavior: 'smooth' });
  }, [markAtBottom, sizeRoom]);
  jumpRef.current = jumpToLatest;
  useEffect(() => {
    const b = downRef.current;
    if (!b) return;
    let sx = 0, sy = 0, live = false;
    const start = (e: TouchEvent) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      sx = t.clientX; sy = t.clientY; live = true;
    };
    const end = (e: TouchEvent) => {
      if (!live) return;
      live = false;
      e.preventDefault();
      const t = e.changedTouches[0];
      if (Math.abs(t.clientX - sx) + Math.abs(t.clientY - sy) < 14) jumpRef.current();
    };
    const cancel = () => { live = false; };
    b.addEventListener('touchstart', start, { passive: false });
    b.addEventListener('touchend', end, { passive: false });
    b.addEventListener('touchcancel', cancel);
    return () => {
      b.removeEventListener('touchstart', start);
      b.removeEventListener('touchend', end);
      b.removeEventListener('touchcancel', cancel);
    };
  }, [atBottom]);

  /* Thread switches swap the thread and re-pin the follow (a switch is a
     deliberate jump to the newest line). The floor pin itself lives in the
     layout effect below (before paint); this one only swaps + marks. */
  /* The thread on screen right now, readable from a reply that started in an
     earlier one (his call, Oct 20: a new chat is fresh, so the mic, the voice
     and the old reply all stop at the switch). */
  const threadNow = useRef(threadId);
  threadNow.current = threadId;
  useEffect(() => {
    if (loadedId === threadId) return;
    stopListening();
    pin.current = null;
    rise.current = null;
    setLoadedId(threadId);
    markAtBottom(true);
    setMsgs(messagesFor(threadId));
  }, [threadId, loadedId, markAtBottom]);

  /* Pin the view to the floor on mount and on thread switches, before paint.
     The follow effect below handles streams; this one handles the jump —
     without it, a reload or a switch paints scrolled-up for one frame while
     the photos (MsgImage) load in, then snaps down: the top-of-history
     shutter. useLayoutEffect, not useEffect: it must run before the browser
     paints, or the wrong frame is the one you see. */
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [threadId]);
  const [viewing, setViewing] = useState<{ url: string; alt: string } | null>(null);
  /* The box open over a message, so its height can follow what is in it
     (below). Only one message is ever being edited, so one ref is enough. */
  const editRef = useRef<HTMLTextAreaElement>(null);
  /* Which message is being rewritten, and what is in the box. One at a time, and
     `null` for none — wove keeps the same single `EDITSTATE` (1711). */
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);

  /* Save the thread when a reply completes — not per chunk. Streaming used
     to rewrite all of storage on every piece of the reply. The messages stay
     in state while they stream; storage catches up when the reply lands.
     Pointers only (§4.15): `body` (the full API request, base64 inside) and
     `url` (the data URL) are stripped before writing — a photo-heavy chat
     would otherwise fill the ~5MB localStorage box and silently stop sticking.
     What survives is the upload id; bytes are re-looked-up with uploadData()
     when the thread renders. Old threads that already carry `url` still render. */
  /** A plan card changed (approved, cancelled, undone): keep it on its message. */
  const setPlan = (id: number, plan: Plan) => {
    setMsgs((m) => {
      const next = m.map((x) => (x.id === id ? { ...x, plan } : x));
      saveNow(next);
      return next;
    });
  };

  const saveNow = (messages: Msg[]) => {
    if (!threadId) return;
    const thread = getThread(threadId);
    if (!thread) return;
    const stripped: Msg[] = messages.map((m) => {
      if (!m.attachments && !m.body) return m;
      const { body: _body, ...rest } = m;
      void _body;
      return {
        ...rest,
        ...(rest.attachments
          ? {
              attachments: rest.attachments.map((a) => {
                const { url: _url, ...kept } = a;
                void _url;
                return kept;
              }),
            }
          : null),
      };
    });
    saveThread({ ...thread, messages: stripped });
  };
  /* The id whose Copy just worked, so that button can be a tick for a moment
     (wove swaps the icon the same way, 1704). Zero is no message: ids are
     `Date.now()`, so no real one is ever 0. */
  const [copied, setCopied] = useState(0);
  /* Which reply has its receipt line open ("Read the overview · Listed 0
     events…"). Hidden by default (his ask, Dec 28): the chat shows the
     answer, and the reply's Details button shows what Eumae did for it. */
  const [details, setDetails] = useState<Msg['id'] | null>(null);

  /* Keep the newest line in view as pieces land. The mockup scrolls its thread
     the same way (1882); the trigger here is the thread itself, since a piece of
     the reply arriving *is* a render. Conditional: arriving pieces carry the
     view down only while you are at the bottom — the moment you scroll up to
     read, the stream stops pulling and the down-button appears instead. New
     sends and thread switches re-pin (both are deliberate jumps to the
     newest line). */
  /* His call (Oct 21, same as the office chat): once Eumae's reply starts, the
     view holds her first line at the top so you read from the start, and it
     never chases the end of the message as it grows. Short replies still sit
     at the floor. Scrolling up by hand stops all of it. */
  useEffect(() => {
    /* Your newest message is pinned near the top (Dec 28): the reply grows
       into the room under it and nothing chases it. */
    if (pin.current != null && msgs.some((m) => m.id === pin.current)) return;
    if (!atBottomRef.current) return;
    const el = scroller.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.clientHeight;
    const last = msgs[msgs.length - 1];
    if (!last || last.role === 'you') { el.scrollTop = bottom; return; }
    const node = el.querySelector<HTMLElement>(`[data-mid="${last.id}"]`);
    if (!node) { el.scrollTop = bottom; return; }
    const top = node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8;
    el.scrollTop = Math.min(bottom, Math.max(el.scrollTop, top));
  }, [msgs]);

  /* Before paint, on every change to the thread: size the room, and for a
     message just sent, pin it and play the rise. The input already cleared
     (Composer); the bubble appears at the composer's line at its final x,
     fades in over 70ms and rises 450ms to its slot while the older messages
     scroll up with it (mock-send.html, same numbers). */
  useLayoutEffect(() => {
    const target = sizeRoom();
    const r = rise.current;
    const el = scroller.current;
    if (!r || !el) return;
    const node = el.querySelector<HTMLElement>(`[data-mid="${r.id}"]`);
    if (!node || target == null) return;
    rise.current = null;
    riseAnims.current.forEach((a) => a.finish());
    riseAnims.current = [];
    el.scrollTop = target;
    if (r.startTop == null || motionReduced() || typeof node.animate !== 'function') return;
    const thread = el.querySelector<HTMLElement>('.thread');
    const col = node.querySelector<HTMLElement>('.msgCol') ?? node;
    const finalTop = node.getBoundingClientRect().top;
    const D = r.anchor && r.anchor.isConnected ? r.a0 - r.anchor.getBoundingClientRect().top : 0;
    const B = r.startTop - finalTop - D;
    /* `translate`, not `transform`: the rail owns the thread's transform
       (its sideways shift), and the two compose instead of fighting. */
    const opts = { duration: RISE_MS, easing: RISE_EASE };
    if (thread && Math.abs(D) > 0.5) riseAnims.current.push(thread.animate([{ translate: `0 ${D}px` }, { translate: '0 0' }], opts));
    riseAnims.current.push(col.animate([{ translate: `0 ${B}px` }, { translate: '0 0' }], opts));
    riseAnims.current.push(col.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 70, easing: 'linear' }));
  }, [msgs, sizeRoom]);

  /* The room follows the screen: the keyboard going down, a rotation. */
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => sizeRoom());
    ro.observe(el);
    return () => ro.disconnect();
  }, [sizeRoom]);

  /* The top bar floats over the thread so messages fade under it (Dec 28);
     the thread's top padding and the fade read its height from --topH. */
  useLayoutEffect(() => {
    const card = scroller.current?.closest<HTMLElement>('.shChat');
    const head = card?.querySelector<HTMLElement>('.shTop');
    if (!card || !head) return;
    const put = () => card.style.setProperty('--topH', `${head.offsetHeight}px`);
    put();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(put);
    ro.observe(head);
    return () => ro.disconnect();
  }, []);

  /* The edit box fits what it holds, capped the way the composer is and for the
     same reasons (Composer.tsx: 160px, then it scrolls): a message of a
     paragraph shows as a paragraph, and the box never takes the thread to do
     it. It is fitted on the next frame because this runs on the render that
     opened the box, when React has not put the text in the node yet — measure
     there and it measures an empty field. */
  useEffect(() => {
    const el = editRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    });
  }, [editing]);

  /* `history` is the thread this message belongs to. It is an argument — rather
     than always `msgs` — because one caller cannot wait for the state to catch
     up: an edit cuts the thread and re-sends in the same breath (`sendEdit`), and
     on that render `msgs` is still the list with the old message and its reply
     in it. Everything else leaves it out and sends the thread as it stands. */
  const send = (text: string, byVoice = false, history?: Msg[]) => {
    /* Mode changes only when the person taps it (his call, Oct 19). The old
       word trigger flipped "make me a task" into Build, whose html-block order
       beat Eumae's tools, and the switch stuck for the rest of the chat. */

    const custom = findRole(turn.role) ?? null;
    const body = toApiBody(
      buildRequest(turn, refs, text),
      withPlanNotes(history ?? msgs),
      custom,
    );
    /* The chat's page, so an edit changes that code rather than a memory of it.
       All three of these ride as this turn's app context, which the server
       places after Eumae's instructions (api/_prompts.ts). */
    const sbx = sandboxContext(threadId);
    const thing = wantsAThing(text);
    body.data.prompt.context = [sbx, thing ? thingHint(thing) : '', saidNoHint(text)].filter(Boolean).join('');

    /* Two ids from one counter — the turn, and the reply it is
       waiting for — so the reply can still be found in the list while pieces of
       it are arriving and the list is being appended to. */
    const id = msgId();
    const replyId = msgId();
    const now = Date.now();
    const isFirst = msgs.length === 0;
    /* Where the composer's text line is and where the older messages sit, as
       they are this instant: the rise starts from here (layout effect above). */
    {
      const ta = document.getElementById('composer-input');
      const anchor = scroller.current?.querySelector('.thread')?.firstElementChild ?? null;
      rise.current = {
        id,
        startTop: ta ? ta.getBoundingClientRect().top - 1 : null,
        anchor,
        a0: anchor ? anchor.getBoundingClientRect().top : 0,
      };
      pin.current = id;
    }
    setMsgs((m) => {
      const next: Msg[] = [
        ...m,
        // Pointers only (§4.15): the upload id survives in storage, the data URL
        // does not — saveNow strips `body` and `url` before writing. Bytes are
        // looked up with uploadData() at send-time (above, via refs) and at
        // render-time (below, via uploadId).
        { id, role: 'you', text, attachments: refs.map((r) => ({ label: r.label, icon: r.icon, uploadId: r.uploadId, url: r.url })), ts: now },
        { id: replyId, role: 'eumae', text: '', streaming: true, ts: now },
      ];
      saveNow(next);
      return next;
    });
    /* Title the thread from the first user message. Outside the updater —
       updaters must stay pure. */
    if (isFirst && threadId && text.trim()) {
      const thread = getThread(threadId);
      if (thread) saveThread({ ...thread, title: titleFor(text) });
    }
    /* Your own send re-pins the follow: you wrote it, you mean the newest. */
    markAtBottom(true);
    /* Attachments belong to the message that carried them. The composer clears;
       the message keeps them. */
    clearRefs();

    /* The clip is the opening of it: a log row is a sentence, not a transcript.
       Where the mic sent it the row says so — the same flag the mockup reads
       back to have the answer spoken aloud (1857 → 1902). */
    /* No log for the message itself — the thread is the record. The log
       keeps actions: searches, tools, saves. */

    inFlight.current += 1;
    const ac = new AbortController();
    aborters.current.add(ac);
    setGenerating(true);
    /* A voice send reads its own reply aloud as it streams: the first complete
       sentence starts speaking about a second after it is complete, while the
       rest is still arriving — instead of waiting for the whole reply. */
    const voiceId = byVoice ? startVoiceReply(notify) : 0;
    /* The counter always comes back down, even if the reply path throws
       between increment and resolve: a stuck counter reads as a reply
       forever in flight, and the mic refuses until reload. */
    const streamDone = () => {
      inFlight.current = Math.max(0, inFlight.current - 1);
      aborters.current.delete(ac);
      if (inFlight.current === 0) setGenerating(false);
    };
    /* The card still waiting in this chat, if any: this turn adds to it. */
    const openMsg = [...(history ?? msgs)].reverse().find((m) => m.plan?.status === 'pending');
    const sentIn = threadId;
    const moved = () => threadNow.current !== sentIn;
    void runEumaeTurn(body, 'Chat', (full) => {
      if (moved()) return;
      /* The whole text so far, not the new piece: replacing what the bubble shows
         is the only way two pieces arriving out of order could not show up as a
         sentence in the wrong order. The dots go away with the first piece, which
         is this same update. */
      setMsgs((m) => m.map((x) => (x.id === replyId ? { ...x, text: full } : x)));
      if (byVoice) feedVoiceReply(voiceId, full);
    }, { threadId: sentIn, openPlanId: openMsg?.plan?.id, signal: ac.signal }).then((reply) => {
      streamDone();
      /* The meter moved by one reply: read it again, and say so once when the
         reply crossed the person's own warning line (src/usage.ts). Both sides
         of the comparison come from the meter, so the toast fires on the one
         reply that crosses, not on every reply after it. */
      const wasPct = usageMeter()?.usedPct ?? 0;
      void refreshUsage().then((next) => {
        const warnAt = usageWarn.read();
        if (next && warnAt > 0 && wasPct < warnAt && next.usedPct >= warnAt) {
          notify(
            next.usedPct >= 100
              ? 'You’ve used all of this month’s AI usage.'
              : `You’ve used ${next.usedPct}% of this month’s AI usage.`,
          );
        }
      });
      /* You left for another chat while this was answering: the words are kept
         in the chat they belong to, and nothing else happens (no voice, no
         Sandbox, no office). */
      if (moved()) {
        if (sentIn) {
          saveNow(
            messagesFor(sentIn).map((x) =>
              x.id === replyId
                ? { ...x, streaming: false, text: reply.text, note: reply.error ?? undefined, code: reply.code }
                : x,
            ),
          );
        }
        return;
      }
      /* The icons under this reply fade in one by one (only this one, now). */
      setFreshDone(replyId);
      window.setTimeout(() => setFreshDone((f) => (f === replyId ? null : f)), 700);
      /* A page in the reply goes to the Sandbox; the bubble keeps the words. */
      const pulled = reply.ok ? extractHtml(reply.text) : { html: null, rest: reply.text };
      let made: Msg['made'];
      if (pulled.html) {
        const r = addFromReply(threadId, pulled.html, text.trim());
        made = { id: r.item.id, v: r.item.versions.length, title: r.item.title };
        reply = { ...reply, text: pulled.rest || (r.isNew ? `Made ${r.item.title}.` : `Updated ${r.item.title}.`) };
        openSbx(r.item.id);
        if (wide) openPanel('sandbox');
        notify(r.isNew ? `Made ${r.item.title}` : `${r.item.title} is now v${made.v}`, { undo: r.undo });
        logEv({ area: 'Chat', text: r.isNew ? `Made in Sandbox: ${r.item.title}` : `Sandbox v${made.v}: ${r.item.title}` });
      }
      setMsgs((m) => {
        /* One open card per chat. A reply that changed the waiting card moves it
           down to this reply; if the person approved or cancelled the old card
           while Eumae was answering, only what this turn added becomes a new card. */
        let plan = reply.plan;
        const oldNow = openMsg ? m.find((x) => x.id === openMsg.id)?.plan : undefined;
        const carried = !!plan && !!openMsg?.plan && plan.id === openMsg.plan.id;
        if (plan && carried && oldNow?.status !== 'pending') plan = detachFresh(plan) ?? undefined;
        if (plan && !plan.steps.length) plan = undefined;
        const emptied = carried && !!reply.plan && !reply.plan.steps.length;
        const next = m.map((x) =>
          x.id === replyId
            ? {
                ...x,
                streaming: false,
                text: reply.text,
                note: reply.error ?? undefined,
                code: reply.code,
                sources: reply.sources,
                ...(plan ? { plan } : {}),
                ...(reply.steps.length ? { steps: reply.steps } : {}),
                ...(made ? { made } : {}),
              }
            : carried && x.id === openMsg!.id && oldNow?.status === 'pending'
              ? emptied
                ? { ...x, plan: { ...x.plan!, status: 'cancelled' as const } }
                : { ...x, plan: undefined }
              : x,
        );
        saveNow(next);
        return next;
      });

      /* The reply is the other half of what happened, so it is logged the same way
         the message was — one row per event, with its own dot when it went badly
         (`LogStatus`, log.ts:18), so Logs shows a failed ask without having to
         read the sentence. */
      if (!reply.ok && !reply.stopped) {
        /* Running out of usage is not a failure — it is the month's allowance
           doing its job — so it gets a plain row, not a red one. */
        logEv({
          area: 'Chat',
          text: `No reply: ${reply.error}`,
          status: reply.code === 'usage_exhausted' ? 'warn' : 'bad',
        });
      }
      if (reply.open) setFocus({ k: reply.open.k, id: reply.open.id });
      /* Search grounded this reply — an action worth a row. The query is the
         useful part, not the answer text. */
      if (reply.ok && reply.sources && reply.sources.length > 0) {
        logEv({ area: 'Chat', text: `Searched: ${reply.sources.length} source${reply.sources.length === 1 ? '' : 's'}` });
      }

      /* The streaming read-aloud ends with the stream: the held-back tail is
         spoken, or a failed reply says why once. A reply is only read when the
         mic asked — the mockup carries `byVoice` from the send to here for
         exactly this (1902). */
      if (byVoice) endVoiceReply(voiceId, reply.ok, reply.error ?? undefined);
    });
  };

  /** Copy one message. The receipt is wove's: the button becomes a tick for a
   *  moment and nothing is said, because a toast over the text you just copied is
   *  in the way of the thing you copied it for. A failure is the one case that
   *  gets a sentence — silence there is a button that looks like it worked. */
  const copy = (text: string, id: number) => {
    void copyText(text).then((ok) => {
      if (!ok) {
        notify('Could not copy that');
        return;
      }
      setCopied(id);
      window.setTimeout(() => setCopied((current) => (current === id ? 0 : current)), COPIED_MS);
    });
  };

  /** Open the box on one of your own messages — wove's `wxEdit` (1711). Not while
   *  a reply is arriving, and it says why rather than doing nothing: an edit cuts
   *  the thread from that message on, and a thread being written from two
   *  directions at once is not something either end can make sense of. */
  const startEdit = (m: Msg) => {
    if (inFlight.current > 0) {
      notify('Wait for the reply to finish.');
      return;
    }
    /* Close the full-screen photo first: sending behind the viewer is how a
       send looks like it failed and gets sent twice. */
    setViewing(null);
    setEditing({ id: m.id, text: m.text });
  };

  /** Send the rewritten message. Everything from it on goes — the reply it got,
   *  and anything after that — because the edit is a different question and an
   *  answer to the old one has nothing to stand on (wove truncates the same way,
   *  1722). The thread without them is handed to `send` directly: the state has
   *  not rendered yet, and asking the model about a message that is being
   *  deleted is exactly the bug this argument exists to avoid. */
  const sendEdit = () => {
    const draft = editing;
    if (!draft) return;
    setEditing(null);
    const text = draft.text.trim();
    if (!text) return;
    const at = msgs.findIndex((m) => m.id === draft.id);
    const kept = at < 0 ? msgs : msgs.slice(0, at);
    setMsgs(kept);
    saveNow(kept);
    send(text, false, kept);
  };

  /** Ask again for the same thing — one small icon under a reply, nothing
   *  else. The last user message goes out again as a fresh send (same text,
   *  photo looked up again by id), so regen on a photo thread still carries
   *  the photo. Not while a reply is arriving. */
  const regen = () => {
    if (inFlight.current > 0) {
      notify('Wait for the reply to finish.');
      return;
    }
    let at = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'you') {
        at = i;
        break;
      }
    }
    if (at < 0) return;
    const kept = msgs.slice(0, at);
    setMsgs(kept);
    saveNow(kept);
    send(msgs[at].text, false, kept);
  };

  /* The visible window: newest 100 under day lines. Memoized so a stream of
     pieces re-slices only when the thread changes, not per chunk. */
  const visible = useMemo(() => threadRows(msgs), [msgs]);
  /* Time labels: before the first message, then after an hour's gap. */
  const stamps = useMemo(() => timeLabels(visible.rows.map((r) => r.msg.ts)), [visible]);
  const fromLabel = threads.find((t) => t.id === threadId)?.from;

  return (
    <div className="chat">
      <div className="chatScroll" ref={scroller} onScroll={readBottom}>
        {msgs.length === 0 ? (
          /* An empty chat is empty (his ask, Dec 28): no headline, no
             lines, no starter pills. Just the input bar. */
          <div className="hello" />
        ) : (
          <div className="thread">
            {visible.hidden > 0 ? (
              <div className="dayLine">
                <span>{visible.hidden} older message{visible.hidden === 1 ? '' : 's'} in history</span>
              </div>
            ) : null}
            {fromLabel ? (
              <div className="dayLine">
                <span>Started in {fromLabel}</span>
              </div>
            ) : null}
            {visible.rows.map((row, ri) => (
                <Fragment key={row.msg.id}>
                {stamps[ri] ? <div className="imTime xs m">{stamps[ri]}</div> : null}
                <div className={`msg ${row.msg.role}`} data-mid={row.msg.id}>
                  {(() => {
                    const m = row.msg;
                    return (
                      <div className={`msgCol${editing?.id === m.id ? ' editing' : ''}`}>
                  {editing?.id === m.id ? (
                    /* Your own message, open for rewriting — wove's inline box
                       (1715): the text where the bubble was, Cancel, Send. It sits
                       in `.msgCol`, which on your side is already right-aligned and
                       is given the width the box fills while it is open
                       (tokens.css), so it lands over the message it is replacing
                       and takes the room a bubble is allowed. Escape is Cancel,
                       because the browser offers that reflex to anything holding a
                       draft; Enter sends and Shift+Enter breaks the line, which is
                       what the field at the bottom of the thread already does
                       (Composer.tsx). */
                    <div className="editBox">
                      <textarea
                        className="editIn"
                        id="edit-message"
                        name="edit"
                        ref={editRef}
                        rows={3}
                        value={editing.text}
                        autoFocus
                        onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditing(null);
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            sendEdit();
                          }
                        }}
                      />
                      <div className="editBtns">
                        <button className="editCancel" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                        <button className="editSend" onClick={sendEdit}>
                          Send
                        </button>
                      </div>
                    </div>
                  ) : m.streaming && !m.text ? (
                    /* Thinking (Dec 28): three dots in a travelling wave on the
                       reply's first line, no background. Gone in the same render
                       the first word arrives, which lands in the same spot. */
                    <div className="think" role="status" aria-label="Eumae is thinking">
                      <i />
                      <i />
                      <i />
                    </div>
                  ) : (
                    <>
                      {/* Images stand alone — the picture is the bubble, not
                          something inside it. Text and files go in the bubble
                          below, the way every chat app does it. A saved message
                          carries the upload id (§4.15); MsgImage resolves the
                          bytes, or renders the carried url for older threads. */}
                      {m.attachments && m.attachments.some((a) => a.icon === 'img' && (a.url || a.uploadId)) ? (
                        <div className="msgImgs">
                          {m.attachments
                            .filter((a) => a.icon === 'img' && (a.url || a.uploadId))
                            .map((a) => (
                              <MsgImage
                                key={a.uploadId ?? a.label}
                                label={a.label}
                                uploadId={a.uploadId}
                                url={a.url}
                                onView={(url, alt) => setViewing({ url, alt })}
                              />
                            ))}
                        </div>
                      ) : null}
                      {(m.text ||
                        (m.attachments && m.attachments.some((a) => !(a.icon === 'img' && (a.url || a.uploadId)))) ||
                        m.note ||
                        (m.sources && m.sources.length > 0)) ? (
                        <div className="bubble">
                          {m.attachments && m.attachments.some((a) => !(a.icon === 'img' && (a.url || a.uploadId))) ? (
                            <div className="msgAttaches">
                              {m.attachments
                                .filter((a) => !(a.icon === 'img' && (a.url || a.uploadId)))
                                .map((a) => (
                                  <div key={a.uploadId ?? a.label} className="msgAttach">
                                    <span className="msgAttachName">{a.label}</span>
                                  </div>
                                ))}
                            </div>
                          ) : null}
                          {m.role === 'eumae' && m.text ? (
                            <ReplyBody text={m.text} streaming={m.streaming} />
                          ) : (
                            m.text
                          )}
                          {m.note ? <div className="bubbleNote">{m.note}</div> : null}
                          {/* Out of usage is not an error: the person used the
                              whole month's allowance, so the reply says when it
                              comes back and offers the two doors — the same two
                              Settings shows (Add more usage / Upgrade), both a
                              "coming soon" note while everything is free. */}
                          {m.code === 'usage_exhausted' ? (
                            <div className="btns">
                              <button
                                className="pri"
                                onClick={() =>
                                  notify('More usage can be added at launch. Everything is free while we build.')
                                }
                              >
                                Add more usage
                              </button>
                              <button
                                className="gho"
                                onClick={() =>
                                  notify('Upgrading comes at launch. Everything is free while we build.')
                                }
                              >
                                Upgrade membership
                              </button>
                            </div>
                          ) : null}
                          {m.sources && m.sources.length > 0 ? (
                            <SourcesPill sources={m.sources} />
                          ) : null}
                        </div>
                      ) : null}
                      {m.role === 'eumae' && !m.streaming && details === m.id ? <EumaeSteps steps={m.steps} plan={m.plan} /> : null}
                      {m.plan ? <PlanCard plan={m.plan} notify={notify} onChange={(p) => setPlan(m.id, p)} /> : null}
                      {m.made ? <SbxRow made={m.made} /> : null}
                    </>
                  )}
                  {/* The two buttons under a message, from wove's two rows: `rowA`
                      (1642) is Copy then Read aloud under a reply, `rowU` (1643) is
                      Copy then Edit under your own. Copy is on both, because both
                      are text you might want elsewhere; Edit is only on yours,
                      because a reply is not something you can rewrite. The tick
                      replacing the copy icon for a moment is wove's receipt too
                      (1704), and it is the only one: it says it happened without
                      covering the words that were copied.

                      No row while a reply is still arriving, and none while the box
                      is open: the buttons belong to a message, and mid-stream there
                      is no message yet — just the dots — and mid-edit the message is
                      the box. */}
                  {!m.streaming && m.text && editing?.id !== m.id ? (
                    <div className={`mrow${freshDone === m.id ? ' fresh' : ''}`}>
                      <button
                        className={`mrowBtn${copied === m.id ? ' ok' : ''}`}
                        onClick={() => copy(m.text, m.id)}
                        aria-label="Copy"
                        title="Copy"
                      >
                        <Icon name={copied === m.id ? 'tick' : 'cp'} />
                      </button>
                      {m.role === 'eumae' ? (
                        <>
                          <button
                            className="mrowBtn spk"
                            onClick={() => speak(m.text, notify)}
                            aria-label="Read aloud"
                            title="Read aloud"
                          >
                            <Icon name="spk" />
                          </button>
                          <button
                            className="mrowBtn"
                            onClick={regen}
                            aria-label="Regenerate reply"
                            title="Regenerate reply"
                          >
                            <Icon name="rgn" />
                          </button>
                          {hasEumaeSteps(m.steps, m.plan) ? (
                            <button
                              className={`mrowBtn${details === m.id ? ' on' : ''}`}
                              onClick={() => setDetails((d) => (d === m.id ? null : m.id))}
                              aria-label={details === m.id ? 'Hide details' : 'Show details'}
                              aria-expanded={details === m.id}
                              title="What Eumae did"
                            >
                              <Icon name="inf" />
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <button
                          className="mrowBtn"
                          onClick={() => startEdit(m)}
                          aria-label="Edit"
                          title="Edit"
                        >
                          <Icon name="ed" />
                        </button>
                      )}
                      </div>
                    ) : null}
                    </div>
                    );
                  })()}
                </div>
                </Fragment>
            ))}
          </div>
        )}
        {/* Room under the thread so your newest message can sit near the top
            (sized by sizeRoom, never by React). */}
        <div className="tailRoom" ref={roomRef} aria-hidden="true" />
      </div>

      <div className="chatFoot">
        {/* The mic needs to know whether a reply is in flight, and only this
            screen knows: the count is kept here (1857) and read there (1757). */}
        <Composer onSend={send} busy={() => inFlight.current > 0} generating={generating} onStop={stop} />
        {/* Down to the newest line. Shows only when you have left the bottom —
            at the floor it would cover the reply for no reason. Jumping is a
            user act, so it re-pins the follow and the stream resumes carrying
            the view. No pill, no count: the mockup's shape is one arrow. */}
        {!atBottom && (
          <button ref={downRef} className="chatDown" onMouseDown={(e) => e.preventDefault()} onClick={jumpToLatest} aria-label="Scroll to latest" title="Scroll to latest">
            <Icon name="dn" />
          </button>
        )}
      </div>

      {viewing && (
        <ImageViewer url={viewing.url} alt={viewing.alt} onClose={() => setViewing(null)} />
      )}

    </div>
  );
}
