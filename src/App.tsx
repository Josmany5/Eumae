import { discardFresh } from './focus';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { flushSync } from 'react-dom';
import type { TabId } from './components/shell/tabs';
import MenuPage from './components/shell/MenuPage';
import BrainMenu, { BrainTitle } from './components/shell/menus/BrainMenu';
import { openMenu, menuOpen as mnOpen, resetChat } from './menus';
import Toast from './components/shell/Toast';
import Settings from './components/settings/Settings';
import SignIn from './components/SignIn';
import Office from './components/shell/Office';
import Rail from './components/shell/Rail';
import RoomSheet, { type SheetHeight, type SheetPage } from './components/shell/RoomSheet';
import PushPages from './components/shell/PushPages';
import ShortcutBar, { type BarCtl, type BarExtra } from './components/shell/ShortcutBar';
import { ROOMS, SH_ICONS, type RoomKey } from './components/shell/rooms';
import { clamp, ownsSideways, reducedMotion, bindTouch, scrollerOf, atBottom, settleMoving, cancelGestures, fingerDown, HOME_ZONE, type TouchGesture } from './components/shell/drag';
import { Spring, SPRING_OPEN, SPRING_CLOSE, SPRING_CARD_OPEN, SPRING_CARD_CLOSE, project, rubber, toPxS } from './components/shell/spring';
import { haptic } from './components/shell/haptic';
import ChatScreen from './screens/ChatScreen';
import { PAGES } from './pages';
import { NavContext, DEFAULT_TURN, type Nav, type PanelView, type Ref, type Turn, type NotifyOpts, type ToastMsg } from './nav';
import {
  createThread,
  deleteThread,
  getThread,
  getThreads,
  saveThread,
  setCurrentThreadId,
  snapshotThreads,
  restoreThreads,
  THREADS_EVENT,
  type Thread,
} from './threads';
import { boot, saveNav } from './boot';
import { useAuth } from './auth';
import { startSync } from './sync';
import { logEv } from './log';
import { saveUpload, uploadData } from './uploads';

/** A full page pushed over chat — from the menu, or a "View" in chat. */
interface Pushed {
  page: string;
  arg?: unknown;
}

/** How deep a stack of pages (or of pages inside a sheet) may get. A fourth
 *  push drops the oldest, so going back never turns into a long walk. */
const STACK_CAP = 3;
const capped = <T,>(list: T[]): T[] => (list.length > STACK_CAP ? list.slice(-STACK_CAP) : list);

/** Which launcher a sheet came from, so closing it lands you back there. */
type Origin = 'rail' | 'bar' | null;

/* The keyboard, honestly tracked. `visualViewport` is the one API that says
   what the keyboard actually did: when it opens, the viewport shrinks and
   `documentElement.clientHeight - visualViewport.height` is roughly the
   keyboard's height. A 160px shrink means a keyboard; smaller shrinks are the
   URL bar collapsing, the devtools, split-screen — none of which should hide
   the tab bar. Focus/blur on fields back it up (some Android keyboards report
   late), and blur always closes: a stuck hidden tab bar strands navigation.
   One place, one class (`kbd-open` on `#app`), every screen benefits.

   It also pins the app to what is actually visible (his report, Dec 28: a
   ~70px gap between the bar and the keyboard). iOS Safari does not shrink
   the page for the keyboard: it keeps the full height and pans the visible
   part (visualViewport.offsetTop) to show the field, so the bar's bottom
   padding and the home-indicator inset stayed between it and the keyboard.
   While the keyboard is up, `--vv-h` / `--vv-top` on <html> carry the visible
   height and where it starts; `#app.kbd-open` takes exactly that box
   (tokens.css), so the bar's bottom is the keyboard's top, whether or not
   Safari panned. Re-read on every resize and scroll of the viewport, once a
   frame. Pinch-zoomed, it leaves the layout alone. */
function isTypingField(el: Element | null): boolean {
  return !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || (el instanceof HTMLElement && el.isContentEditable));
}

/** Put the keyboard down for the chat card: blur a field inside `scope` and
 *  drop the keyboard layout now (the hook's focusout unpins --vv-h/--vv-top
 *  in the same task), so whatever opens next (the menu page, a room) lays out
 *  at the full screen height, not the keyboard-shrunk one. iOS can leave the
 *  page panned for a frame after the blur; put it back at the top. */
function dropKeyboard(scope: Element | null | undefined): boolean {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !scope?.contains(a) || !isTypingField(a)) return false;
  a.blur();
  if (window.scrollY || document.documentElement.scrollTop) window.scrollTo(0, 0);
  return true;
}

function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    const pin = (on: boolean) => {
      const vv = window.visualViewport;
      if (on && vv && vv.scale < 1.01) {
        root.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
        root.style.setProperty('--vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      } else {
        root.style.removeProperty('--vv-h');
        root.style.removeProperty('--vv-top');
      }
    };
    const read = () => {
      frame = 0;
      const vv = window.visualViewport;
      if (!vv) return;
      const shrink = root.clientHeight - vv.height;
      /* A keyboard only counts while a field has focus (Dec 28, his report:
         swiping the menu open with the keyboard up broke the layout). After a
         blur the viewport keeps reporting the shrink for the ~250ms the
         keyboard takes to go down; re-pinning on those frames sized the app,
         and the card sliding off, to the shrinking viewport. */
      const on = shrink > 160 && isTypingField(document.activeElement);
      setOpen(on);
      pin(on);
    };
    const onResize = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) {
        // Give the viewport a beat to shrink — Android reports late. The resize
        // handler corrects if this was optimistic.
        window.setTimeout(onResize, 120);
      }
    };
    const onFocusOut = () => {
      setOpen(false);
      pin(false);
    };
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', onResize);
      vv.addEventListener('scroll', onResize);
    }
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    read();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      if (vv) {
        vv.removeEventListener('resize', onResize);
        vv.removeEventListener('scroll', onResize);
      }
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      pin(false);
    };
  }, []);
  return open;
}

/* The door. Nothing else mounts until a real person is signed in: boot, the
   stores, sync and every screen live in Shell below, so a signed-out visitor
   never reaches them — or starts a sync under a session that is not theirs.
   `useAuth` is the only thing this component reads (src/auth.ts refuses a
   leftover guest session and settles it as signed out), and SignIn is
   everything it renders while the answer is not `signed-in`. The server
   enforces the same rule on its own, with a 401 (api/ai.ts). */
/* The chat card (Dec 28). Its corner, about the iPhone's own screen corner
   (shell.css --sh-card-r says the same); the px of travel over which that
   corner rounds in as the card starts to move; how far past the right edge
   it parks, so its shadow has left the screen too. The menu page underneath
   sits at MENU_SCALE and MENU_DIM opacity while the card covers it and rises
   to 1 as the card leaves: a quieter version of the depth in his reference
   recording (there ~0.93 and ~0.5). */
const CARD_R = 50;
/** At this width and up the rail docks beside the chat (full height, the chat
 *  column narrows); below it the rail is a short panel over the chat body. */
const RAIL_DOCK_MQ = '(min-width: 900px)';
const railDocks = () => typeof window !== 'undefined' && window.matchMedia(RAIL_DOCK_MQ).matches;
const CARD_RAMP = 24;
const CARD_GAP = 40;
const MENU_SCALE = 0.9;
const MENU_DIM = 0.3;
/* The menu page grows from MENU_SCALE to exactly its size as the card
   clears, and stops: no overshoot (his call, Dec 28). */
const menuZoom = (p: number) => p;

export default function App() {
  const account = useAuth();
  if (account.status !== 'signed-in') return <SignIn account={account} />;
  return <Shell />;
}

function Shell() {
  /* One boot, before first paint: thread id + messages + list + the
     reload-keeps / reopen-fresh rule, computed once and memoized inside
     boot.ts (StrictMode double-invokes initializers — without the memo a
     cold open would create two threads and orphan the first). */
  const [snap] = useState(() => boot());
  /* The data layer: the stores stay the working copy; sync carries them to
     the account in the background (src/sync.ts). Started once, here. */
  useEffect(() => {
    void startSync();
  }, []);

  /* ── The shell (his spec, Dec 26) ───────────────────────────────────────
     Chat is home base and always mounted. Under it, the menu: a full page the
     chat card slides away from (Dec 28). Over it, in order of height:
       the rail (right) — the launcher in line with the chat;
       full pages from the menu, pushed in from the right;
       a room's sheet, from the rail or the shortcut bar.
     A launcher stays open under what it opened, so closing a page or a sheet
     lands you back on the menu, rail or bar you came from. The shell saves no
     data; reload restores only the full pages, as before. */
  const [stack, setStack] = useState<Pushed[]>(() => capped(snap.stack.filter((p) => p.page in PAGES)));
  const [leaving, setLeaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [barOpen, setBarOpen] = useState(false);
  const [room, setRoom] = useState<RoomKey | null>(null);
  const [roomFrom, setRoomFrom] = useState<Origin>(null);
  const [sheetHeight, setSheetHeight] = useState<SheetHeight>('full');
  const [sheetStack, setSheetStack] = useState<SheetPage[]>([]);

  /* The space follows what you're looking at: chat's accent on chat, the
     Console's while a room or a page is up, so the pages keep their colors. */
  const tab: TabId = room || stack.length ? 'console' : 'chat';
  useLayoutEffect(() => {
    document.documentElement.dataset.space = tab;
  }, [tab]);

  /* Settings' open state + section seed from boot, so a reload inside
     Settings → Voice lands back on Voice. */
  const [settingsOpen, setSettingsOpen] = useState(() => snap.settingsOpen);
  const [settingsView, setSettingsView] = useState<string | null>(() => snap.settingsView);
  const [toast, setToast] = useState<ToastMsg | null>(null);

  /* Eumae's office. No longer a door in the chrome: it opens where a page
     asks for it (a tapped task, a made page, a plan) and from the menu's
     "Eumae's office" row. `panelView` outlives `panelOpen`. */
  const [panelOpen, setPanelOpen] = useState(() => snap.panelOpen);
  /* Closing the office throws away a new item from More that was never saved (his call, Oct 25). */
  useEffect(() => {
    if (!panelOpen) discardFresh();
  }, [panelOpen]);
  const [panelView, setPanelView] = useState<PanelView>(() => snap.panelView);
  /** What Eumae is holding on this conversation. Local until the files work. */
  const [refs, setRefs] = useState<Ref[]>([]);
  /** How Eumae answers on this chat — the `+` menu writes it, the chip above
   *  the input reads it back. */
  const [turn, setTurnState] = useState<Turn>(DEFAULT_TURN);

  const notify = useCallback((msg: string, opts?: NotifyOpts) => setToast({ msg, undo: opts?.undo, id: Date.now() }), []);

  const closePanel = useCallback(() => setPanelOpen(false), []);
  const openPanel = useCallback((view?: PanelView) => {
    if (view) setPanelView(view);
    setPanelOpen(true);
  }, []);
  const togglePanel = useCallback(() => setPanelOpen((o) => !o), []);
  /* `openAdd` used to open the old "Add to this chat" window (AddSheet, retired
     Dec 28). Its settings now live in the "Eumae ▾" menu, so "/" opens that. */
  const openAdd = useCallback(() => openMenu('brain'), []);
  const setTurn = useCallback(
    (patch: Partial<Turn>) => setTurnState((t) => ({ ...t, ...patch })),
    [],
  );

  /** The one file input in the app. It lives here so every control that attaches
   *  opens the same node — the paperclip and the rail's "Attach an item" row
   *  today (§4.4). Two inputs would be two readers, and the last time a control
   *  grew a second door to one room that was the bug. */
  const fileRef = useRef<HTMLInputElement>(null);
  /* The + menu's three tiles open the same input with the picker each one
     means (Dec 28): Camera straight to the camera, Photos the photo and
     video library, Files everything. Set just before the click, so every
     door still opens one node. After a pick from the + menu the composer
     takes focus back, so the keyboard returns. */
  const refocus = useRef(false);
  const pickFile = useCallback((kind?: 'camera' | 'photos' | 'files') => {
    const el = fileRef.current;
    if (!el) return;
    if (kind === 'camera') {
      el.accept = 'image/*';
      el.setAttribute('capture', 'environment');
    } else if (kind === 'photos') {
      el.accept = 'image/*,video/*';
      el.removeAttribute('capture');
    } else {
      el.removeAttribute('accept');
      el.removeAttribute('capture');
    }
    refocus.current = !!kind;
    el.click();
  }, []);
  const backToInput = useCallback(() => {
    if (!refocus.current) return;
    refocus.current = false;
    document.getElementById('composer-input')?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const el = fileRef.current;
    if (!el) return;
    el.addEventListener('cancel', backToInput);
    return () => el.removeEventListener('cancel', backToInput);
  }, [backToInput]);

  /* Attaching opens nothing but the panel's own list — it never opens the panel.
     That was the bug when the add door and the context door both landed in the
     same room: the panel is where you *read* what's attached, and attaching is
     not also a way to open it. */
  const attach = useCallback(
    (r: Ref) => {
      if (refs.some((x) => x.label === r.label)) {
        notify(`Already attached: ${r.label}`);
        return;
      }
      setRefs((list) => [...list, r]);
      /* No toast — the thumbnail appearing in the composer is the confirmation. */
      logEv({ area: 'Chat', text: `Attached ${r.label}` });
    },
    [refs, notify],
  );

  const detach = useCallback((label: string) => {
    setRefs((list) => list.filter((r) => r.label !== label));
    logEv({ area: 'Chat', text: `Detached ${label}` });
  }, []);

  const clearRefs = useCallback(() => {
    setRefs([]);
  }, []);

  /* What the paperclip and the rail's attach row both land on. The mockup reads
     the file into a data URL, downsizes anything over ~1.1MB to 1568px and sends
     it as an attachment (lines 1805-1815); the send half is the API work's, so
     what's left here is the read — enough to show you your own photo back in the
     panel rather than a filename you have to trust. */
  const onFile = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // Cleared first: picking the same file twice otherwise fires nothing.
      e.target.value = '';
      backToInput();
      if (!file) return;
      try {
        const upload = await saveUpload(file);
        const url = await uploadData(upload.id);
        const icon = upload.kind === 'image' ? 'img' : upload.kind === 'pdf' ? 'pdf' : 'doc';
        // The id is the pointer (§4.15); the url is the live preview only and is
        // stripped before the thread is saved (ChatScreen saveNow).
        attach({ label: upload.name, icon, uploadId: upload.id, url: url ?? undefined });
      } catch {
        notify('Could not read that file.');
      }
    },
    [attach, notify, backToInput],
  );

  /* ── Rooms (sheets) ── */
  const roomRef = useRef<RoomKey | null>(null);
  roomRef.current = room;
  const openRoom = useCallback((key: string, from: Origin = null) => {
    if (!ROOMS.some((r) => r.key === key)) return;
    /* A room is full screen over the chat: the composer's keyboard goes. */
    dropKeyboard(document.querySelector('.shChat'));
    setSheetStack([]);
    setSheetHeight('full');
    setRoomFrom(from);
    setRoom(key as RoomKey);
  }, []);
  /* Put away: the launcher it came from is still open underneath. */
  const closeRoom = useCallback(() => {
    setRoom(null);
    setSheetStack([]);
  }, []);
  const sheetGo = useCallback((page: string, arg?: unknown) => {
    setSheetStack((s) => capped([...s, arg === undefined ? { page } : { page, arg }]));
  }, []);
  const sheetBack = useCallback(() => setSheetStack((s) => s.slice(0, -1)), []);

  /* ── Full pages ── */
  const go = useCallback(
    (page: string, arg?: unknown) => {
      /* With a sheet up, a page opens inside it — never hidden behind it. */
      if (roomRef.current) return sheetGo(page, arg);
      setLeaving(false);
      setStack((s) => capped([...s, arg === undefined ? { page } : { page, arg }]));
    },
    [sheetGo],
  );
  const leavingRef = useRef(false);
  /* Back: the top page springs away (PushPages), then reports it's gone. */
  const back = useCallback(() => {
    if (leavingRef.current) return;
    if (reducedMotion()) {
      setStack((s) => s.slice(0, -1));
      return;
    }
    leavingRef.current = true;
    setLeaving(true);
  }, []);
  useEffect(() => {
    if (!leaving) leavingRef.current = false;
  }, [leaving]);
  /** The top page has left the screen (a back-swipe, or back's spring): pop it. */
  const swipedBack = useCallback(() => {
    setStack((s) => s.slice(0, -1));
    setLeaving(false);
    leavingRef.current = false;
  }, []);

  /** Back to chat with nothing over it. The rail isn't over it (it sits in
   *  line, a workspace beside the chat), so it stays as it is. */
  const toChat = useCallback(() => {
    setStack([]);
    setRoom(null);
    setSheetStack([]);
    setMenuOpen(false);
    setBarOpen(false);
  }, []);
  /* Older callers still speak in tabs: 'chat' is home base; 'console' clears
     the launchers so the page they open next is the one you see. */
  const goTab = useCallback(
    (t: TabId) => {
      if (t === 'chat') return toChat();
      setMenuOpen(false);
      setRailOpen(false);
      setBarOpen(false);
    },
    [toChat],
  );

  /* Settings opened from the menu returns to the menu: the menu stays under it. */
  const openSettings = useCallback((view?: string) => {
    if (view) setSettingsView(view);
    setSettingsOpen(true);
  }, []);

  /* Chat threads — App owns them so the drawer ("New chat", "Recent chats")
     and ChatScreen read the same state. */
  const [threads, setThreads] = useState<Thread[]>(() => snap.threads);
  /* The open thread id boots from the boot snapshot, not from storage
     directly and not from null: boot ran once before first paint and
     already applied the reload-keeps / reopen-fresh rule, so the first
     render knows the thread and ChatScreen paints history frame one. */
  const [currentThreadId, setCurrentId] = useState<string | null>(() => snap.threadId);

  /* Backstop only: boot already resolved the happy path before first paint,
     so this never creates or loads on a normal boot — it covers a corrupt
     stored id (thread deleted elsewhere, storage edited by hand). */
  useEffect(() => {
    if (!currentThreadId || getThread(currentThreadId)) return;
    const fresh = createThread();
    setCurrentThreadId(fresh.id);
    setCurrentId(fresh.id);
    setThreads(getThreads());
  }, [currentThreadId]);

  useEffect(() => {
    const f = () => setThreads(getThreads());
    window.addEventListener(THREADS_EVENT, f);
    return () => window.removeEventListener(THREADS_EVENT, f);
  }, []);

  const newChat = useCallback(() => {
    resetChat();
    const fresh = createThread();
    setCurrentThreadId(fresh.id);
    setCurrentId(fresh.id);
    setThreads(getThreads());
    goTab('chat');
  }, [goTab]);

  const switchThread = useCallback((id: string) => {
    if (id !== currentThreadId) resetChat();
    setCurrentThreadId(id);
    setCurrentId(id);
    setMenuOpen(false);
    goTab('chat');
  }, [goTab, currentThreadId]);

  /* Delete never asks: the chat goes, the toast offers Undo, and Undo puts
     it back and reopens it if it was the one on screen. */
  const removeThread = useCallback((id: string) => {
    const snap = snapshotThreads();
    const wasCurrent = currentThreadId === id;
    deleteThread(id);
    const remaining = getThreads();
    if (wasCurrent) {
      if (remaining.length > 0) {
        setCurrentThreadId(remaining[0].id);
        setCurrentId(remaining[0].id);
      } else {
        const fresh = createThread();
        setCurrentThreadId(fresh.id);
        setCurrentId(fresh.id);
      }
    }
    setThreads(getThreads());
    notify('Chat deleted.', {
      undo: () => {
        restoreThreads(snap);
        if (wasCurrent) {
          setCurrentThreadId(id);
          setCurrentId(id);
        }
        setThreads(getThreads());
      },
    });
  }, [currentThreadId, notify]);

  const renameThread = useCallback((id: string, title: string) => {
    const t = getThread(id);
    if (!t || !title.trim()) return;
    saveThread({ ...t, title: title.trim().slice(0, 80) });
    setThreads(getThreads());
  }, []);

  const nav = useMemo<Nav>(
    () => ({
      go,
      back,
      depth: stack.length,
      goTab,
      openSettings,
      openRoom: (key: string) => openRoom(key),
      notify,
      panelOpen,
      panelView,
      togglePanel,
      openPanel,
      closePanel,
      openAdd,
      refs,
      attach,
      detach,
      clearRefs,
      turn,
      setTurn,
      pickFile,
      threads,
      currentThreadId,
      newChat,
      switchThread,
      removeThread,
      renameThread,
    }),
    [
      go,
      back,
      stack.length,
      goTab,
      openSettings,
      openRoom,
      notify,
      panelOpen,
      panelView,
      togglePanel,
      openPanel,
      closePanel,
      openAdd,
      refs,
      attach,
      detach,
      clearRefs,
      turn,
      setTurn,
      pickFile,
      threads,
      currentThreadId,
      newChat,
      switchThread,
      removeThread,
      renameThread,
    ],
  );

  /* Persist where you are, so a reload restores the open pages and overlays
     (the same small write as before; sheets and launchers start closed). */
  useEffect(() => {
    saveNav(stack.length ? 'console' : 'chat', stack, settingsOpen, settingsView, panelOpen, panelView);
  }, [stack, settingsOpen, settingsView, panelOpen, panelView]);

  /* First paint lands with transitions off (tokens.css `#app.booting`). */
  const [booting, setBooting] = useState(true);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setBooting(false));
    return () => cancelAnimationFrame(frame);
  }, []);

  const kbdOpen = useKeyboardOpen();

  /* The shortcut panel's tiles that aren't rooms: the menu's own pages. They
     open over the panel and, closed, land back on it (like a room). */
  const onBarExtra = (k: BarExtra) => {
    if (k === 'office') return openPanel('context');
    if (k === 'settings') return openSettings();
    setLeaving(false);
    setStack([{ page: k }]);
  };

  /* ── Gestures from chat ──
     Swipe right on chat: the chat card follows your finger off to the right,
     uncovering the menu underneath. Swipe left: the rail.
     Swipe up, once the chat is scrolled to the bottom: the shortcut panel
     rises flush from the bottom edge, 1:1 with the finger, to its rail stop
     or on up to the full-screen grid (scroll-then-gesture: not at the
     bottom, the chat just scrolls). Swiping it back down is the
     panel's own (ShortcutBar). Touch only, through touch events
     (drag.ts says why): on a desktop a mouse drag over chat is text
     selection, and the buttons do the job. A touch that starts in the
     iPhone's home-indicator strip is the system's. */
  const chatCol = useRef<HTMLDivElement>(null);
  const menuEl = useRef<HTMLElement>(null);
  const railEl = useRef<HTMLElement>(null);
  const barCtl = useRef<BarCtl | null>(null);
  /* The rail is not a modal over the chat: no dim, and the chat around it
     keeps its gestures (a swipe right there closes the rail). The menu is not
     over it either but under it, uncovered by the card moving away. */
  const anyOver = !!room || stack.length > 0 || settingsOpen;

  /* ── Springs (Dec 27) ──
     The chat card (menu) and the rail move on springs (spring.ts), not on a CSS
     transition: a release starts the spring from where the finger left the
     panel and at the finger's speed, a finger can catch it again mid-way,
     and the ☰, the wrench, a tap on the dim and Escape run the same spring
     from rest. React state stays the truth: it flips the moment the outcome
     is decided, while inline styles carry the motion; when the spring comes
     to rest exactly on the class's own position the inline styles come off
     in the same frame (html.shSpring keeps CSS transitions out of it), so
     the hand-off can't snap or blink. */
  const [menuSpring] = useState(() => new Spring());
  const [railSpring] = useState(() => new Spring());
  /** A gesture already started the spring toward this state: the effect below skips it. */
  const menuDriven = useRef<boolean | null>(null);
  const railDriven = useRef<boolean | null>(null);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const railOpenRef = useRef(railOpen);
  railOpenRef.current = railOpen;
  /* How far the rail's rows have been revealed this opening (0 → 1). It only
     grows while the rail opens, so its stagger plays on the way in, not out. */
  const reveal = useRef({ rail: 0 });

  const railW = () => railEl.current?.offsetWidth || 92;
  const clearDrawn = (...els: (Element | null | undefined)[]) => {
    for (const el of els) if (el instanceof HTMLElement) el.removeAttribute('style');
  };
  const setReveal = (el: HTMLElement, p: number) => {
    const r = reveal.current;
    r.rail = p <= 0.002 ? 0 : Math.max(r.rail, Math.min(1, p));
    el.style.setProperty('--rv', r.rail.toFixed(3));
  };

  /* ── The card and the page underneath (Dec 28, his reference recording) ──
     The chat — top bar, messages, composer — is one card. Opening the menu
     moves that card right, 1:1 with the finger, and on release it carries on
     off the screen; the menu was underneath the whole time. The moment the
     card moves its corners round to about the iPhone's own screen corner (over
     its first CARD_RAMP px), a hairline and a soft shadow trace its edge, and
     they square off again only as it lands flush. The page underneath comes up
     from slightly smaller and dimmer, the depth his reference has, kept
     quiet. Per frame only transforms and the page's opacity change: the
     corner and shadow are written only while they ramp, so no frame
     re-rasters the long chat. With the rail docked beside it (wide screens),
     only the card's left corners round: its right edge meets the rail, which
     leaves with it. On a phone the rail is a short panel inside the card's
     area, so the card rounds all four corners and the panel rides along. */
  const cardW = () => window.innerWidth + CARD_GAP;
  const cardEdge = useRef(0);
  /** Where the card was last drawn by script (px from home), null at rest on its class. */
  const cardAt = useRef<number | null>(null);
  const menuPage = () => menuEl.current?.firstElementChild;
  const openRail = () => {
    const r = railEl.current;
    return r && r.classList.contains('open') ? r : null;
  };
  /** The card x px from home (0 covering the menu, cardW() fully away). */
  const drawCard = (x: number) => {
    /* Reduced motion: no slide at all; the release crossfades (shell.css). */
    if (reducedMotion()) return;
    const w = cardW();
    const q = clamp(x, 0, w);
    cardAt.current = q;
    const c = chatCol.current;
    if (c) {
      c.style.transform = `translate3d(${q.toFixed(2)}px,0,0)`;
      const e = Math.round(Math.min(1, q / CARD_RAMP) * 20) / 20;
      if (e !== cardEdge.current || !c.style.borderRadius) {
        cardEdge.current = e;
        const r = (e * CARD_R).toFixed(1);
        /* Top corners stay square as it slides, bottom ones round (his call, Dec 28). */
        c.style.borderRadius = openRail() && railDocks() ? `0 0 0 ${r}px` : `0 0 ${r}px ${r}px`;
        c.style.boxShadow = e > 0 ? 'var(--sh-card-shadow)' : 'none';
        c.style.visibility = 'visible';
      }
    }
    /* An open rail is part of the chat's workspace: it leaves with the card. */
    const r = openRail();
    if (r) r.style.transform = `translate3d(${q.toFixed(2)}px,0,0)`;
    const m = menuEl.current;
    if (m) m.style.visibility = 'visible';
    const pg = menuPage();
    if (pg instanceof HTMLElement) {
      const p = q / w;
      const z = menuZoom(Math.min(1, Math.max(0, p)));
      pg.style.transform = `scale(${(MENU_SCALE + (1 - MENU_SCALE) * z).toFixed(4)})`;
      pg.style.opacity = (MENU_DIM + (1 - MENU_DIM) * Math.min(1, p * 1.15)).toFixed(3);
    }
  };
  const clearCard = () => {
    cardEdge.current = 0;
    cardAt.current = null;
    clearDrawn(chatCol.current, menuEl.current, menuPage(), openRail());
  };
  const runMenu = (open: boolean, from: number, v: number) => {
    /* The keyboard goes down with the card: nothing typed is lost. */
    if (open) dropKeyboard(chatCol.current);
    /* The tick lands when the card does: flush home, or the moment its edge
       clears the screen on the way out (it parks a shadow's width further). */
    const edge = window.innerWidth;
    let ticked = open && from >= edge;
    menuSpring.start(from, open ? cardW() : 0, v, open ? SPRING_CARD_OPEN : SPRING_CARD_CLOSE, {
      frame: (x) => {
        drawCard(x);
        if (open && !ticked && x >= edge) {
          ticked = true;
          haptic();
        }
      },
      arrive: () => {
        if (!open) haptic();
      },
      rest: clearCard,
    });
  };
  const settleMenu = (open: boolean, x: number, v: number) => {
    if (reducedMotion()) {
      menuSpring.stop();
      flushSync(() => setMenuOpen(open));
      clearCard();
      return;
    }
    runMenu(open, x, v);
    if (open !== menuOpenRef.current) {
      menuDriven.current = open;
      flushSync(() => setMenuOpen(open));
    }
  };

  /* The rail (Dec 28, his spec). On a phone it is a short panel over the chat
     body, as tall as its rows and centred between the top bar and the input
     bar (equal gap above and below; if they can't all fit, it fills that
     space and scrolls inside). The input bar never moves or changes size.
     The messages keep their exact width and wrapping (his pick, Dec 28, back
     to bf3a2ed): as the panel slides in they slide left --sh-chat-shift as
     one block (a transform on .thread, nothing re-wraps) and the panel lies
     over their right edge. The keyboard goes down when the rail opens, and
     a tap on the input bar closes the rail (his ask, Dec 28). On a wide screen it docks beside the chat as before: the chat
     column's width changes once, at the start (`room` is the width the chat
     keeps for the rail during this motion), and the rail itself only moves
     by transform. */
  /* Where the rail sits on a phone: the space between the bottom of the top
     bar and the top of the input bar, written on <html> (the rail's own
     inline styles are the spring's and get cleared at rest). */
  const RAIL_GAP_MIN = 8;
  const markRail = () => {
    const c = chatCol.current;
    const root = document.documentElement;
    if (!c) return;
    const head = c.querySelector('.shTop');
    const foot = c.querySelector('.chatFoot .cmp') ?? c.querySelector('.chatFoot');
    const sc = railEl.current?.querySelector<HTMLElement>('.shRscroll');
    if (!head || !foot) return;
    const a = head.getBoundingClientRect().bottom;
    const b = foot.getBoundingClientRect().top;
    const space = Math.max(0, b - a);
    /* It fills the whole space (his ask, Dec 28): just under the top bar to
       just above the input bar; the tiles spread out to use it. */
    void sc;
    const h = Math.max(0, space - 2 * RAIL_GAP_MIN);
    const y = a + RAIL_GAP_MIN;
    root.style.setProperty('--sh-rail-y', `${y.toFixed(1)}px`);
    root.style.setProperty('--sh-rail-h', `${h.toFixed(1)}px`);
    root.style.setProperty('--sh-rail-max', `${Math.max(0, space - 2 * RAIL_GAP_MIN).toFixed(1)}px`);
  };
  const chatThread = () => chatCol.current?.querySelector<HTMLElement>('.thread') ?? null;
  const chatShift = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sh-chat-shift')) || 0;
  const drawRail = (p: number, room: boolean) => {
    const r = railEl.current;
    const q = Math.max(0, p);
    railAt.current = q;
    if (r) {
      r.style.transform = `translate3d(${((1 - q) * 100).toFixed(3)}%,0,0)`;
      r.style.visibility = 'visible';
      setReveal(r, q);
    }
    if (railDocks()) {
      const c = chatCol.current;
      if (c) c.style.marginRight = room ? `${railW()}px` : '0px';
      return;
    }
    const t = chatThread();
    if (t) t.style.transform = `translate3d(${(-Math.min(q, 1.1) * chatShift()).toFixed(2)}px,0,0)`;
  };
  const railAt = useRef<number | null>(null);
  const clearRail = () => {
    railAt.current = null;
    clearDrawn(railEl.current, chatCol.current, chatThread());
  };
  const runRail = (open: boolean, from: number, v: number) => {
    const w = railW();
    /* Opening on a phone takes the keyboard down first (his ask, Dec 28): the
       page goes back to its full-screen layout (focusout unpins --vv-h and
       clears kbd-open) and the rail is placed against that, as it is with no
       keyboard. */
    if (open && !railDocks()) dropKeyboard(chatCol.current);
    markRail();
    railSpring.start(from, open ? w : 0, v, open ? SPRING_OPEN : SPRING_CLOSE, {
      frame: (x) => drawRail(x / w, open),
      arrive: haptic,
      rest: () => {
        if (!open) reveal.current.rail = 0;
        clearRail();
      },
    });
  };
  const settleRail = (open: boolean, x: number, v: number) => {
    if (reducedMotion()) {
      railSpring.stop();
      flushSync(() => setRailOpen(open));
      if (open && !railDocks()) dropKeyboard(chatCol.current);
      clearRail();
      return;
    }
    runRail(open, x, v);
    if (open !== railOpenRef.current) {
      railDriven.current = open;
      flushSync(() => setRailOpen(open));
    }
  };

  /* A button, Escape, a picked chat, toChat: every other way the menu or the
     rail opens or closes runs the same spring from wherever the panel is.
     A layout effect, so the first frame is drawn before the browser paints
     the new class. */
  const menuSeen = useRef(menuOpen);
  useLayoutEffect(() => {
    if (menuSeen.current === menuOpen) return;
    menuSeen.current = menuOpen;
    const driven = menuDriven.current === menuOpen;
    menuDriven.current = null;
    if (driven || reducedMotion()) return;
    const run = menuSpring.running;
    runMenu(menuOpen, run ? menuSpring.value : menuOpen ? 0 : cardW(), run ? menuSpring.velocity : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen]);
  const railSeen = useRef(railOpen);
  useLayoutEffect(() => {
    if (railSeen.current === railOpen) return;
    railSeen.current = railOpen;
    const driven = railDriven.current === railOpen;
    railDriven.current = null;
    if (driven || reducedMotion()) return;
    const run = railSpring.running;
    runRail(railOpen, run ? railSpring.value : railOpen ? 0 : railW(), run ? railSpring.velocity : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [railOpen]);
  /* Tapping into the input bar (the keyboard coming up) closes the rail on a
     phone, with its normal spring (his ask, Dec 28). */
  useEffect(() => {
    const c = chatCol.current;
    if (!c) return;
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Element | null;
      if (!isTypingField(t) || !t?.closest('.chatFoot') || railDocks()) return;
      if (railOpenRef.current) setRailOpen(false);
    };
    c.addEventListener('focusin', onFocus);
    return () => c.removeEventListener('focusin', onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* Keep the panel centred between the top bar and the input bar as the
     composer grows (a long draft), the keyboard comes up, or the screen
     turns. */
  useEffect(() => {
    markRail();
    const c = chatCol.current;
    const f = c?.querySelector('.chatFoot');
    const sc = railEl.current?.querySelector('.shRscroll');
    const ro = new ResizeObserver(markRail);
    if (c) ro.observe(c);
    if (f) ro.observe(f);
    /* The rows themselves (a live label appears or goes). */
    if (sc) for (const k of Array.from(sc.children)) ro.observe(k);
    const vv = window.visualViewport;
    window.addEventListener('resize', markRail);
    vv?.addEventListener('resize', markRail);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', markRail);
      vv?.removeEventListener('resize', markRail);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** One finger on a panel: it follows 1:1 from `base` px (0 shut, size open),
   *  stretches with resistance past open (the rail; the card just stops, it is
   *  already off the screen), and on release springs to whichever
   *  end the release would coast to (position + speed × 0.2s, past half). `dir`
   *  is the finger direction that opens it (+1 right for the menu, −1 left for
   *  the rail). `caught` is a moving panel stopped on touchstart: a touch that
   *  never becomes the drag lets it carry on. */
  const panelDrag = (
    which: 'menu' | 'rail',
    base: number,
    caught: boolean,
    room: boolean,
  ): Pick<TouchGesture, 'move' | 'end' | 'abort'> => {
    const size = which === 'menu' ? cardW() : railW();
    const dir = which === 'menu' ? 1 : -1;
    const settle = which === 'menu' ? settleMenu : settleRail;
    const isOpen = () => (which === 'menu' ? menuOpenRef.current : railOpenRef.current);
    let shown = base;
    return {
      move: (dx) => {
        const x = base + dir * dx;
        if (which === 'menu') {
          shown = clamp(x, 0, size);
          drawCard(shown);
          return;
        }
        shown = x > size ? size + rubber(x - size) : Math.max(0, x);
        drawRail(shown / size, room);
      },
      end: (_dx, _dy, vx, _vy, cancelled) => {
        let v = dir * toPxS(vx);
        /* Out in the stretch, the panel moved at a fraction of the finger. */
        if (shown > size) v *= 0.3;
        /* A touch the system took away (or one whose end was lost) carries
           no intent: the panel goes to whichever end is nearer. */
        settle(cancelled ? shown > size / 2 : project(shown, v) > size / 2, shown, cancelled ? 0 : v);
      },
      abort: () => {
        if (caught) settle(isOpen(), base, 0);
      },
    };
  };
  /** Catch the panel if it's moving; where it is now, in px from shut. */
  const grab = (which: 'menu' | 'rail'): { base: number; caught: boolean } => {
    const sp = which === 'menu' ? menuSpring : railSpring;
    if (sp.running) return { base: sp.stop(), caught: true };
    const open = which === 'menu' ? menuOpenRef.current : railOpenRef.current;
    return { base: open ? (which === 'menu' ? cardW() : railW()) : 0, caught: false };
  };

  /* Swipe the open rail back right, from the rail or from the chat beside it. */
  const railClose = (): TouchGesture => {
    const g = grab('rail');
    return {
      maybe: (dx, dy) => Math.abs(dx) > Math.abs(dy),
      decide: (dx, dy) => Math.abs(dx) > Math.abs(dy),
      ...panelDrag('rail', g.base, g.caught, false),
    };
  };

  const chatGesture = (e: TouchEvent): TouchGesture | null => {
    if (anyOver) return null;
    /* A menu open over the chat (+ or Eumae ▾) owns its own swipes. */
    if (mnOpen()) return null;
    if ((e.target as Element | null)?.closest?.('.mnCard')) return null;
    /* The card on its way (opening or closing): the finger catches it where it
       is and carries it either way. A touch that lets go without dragging —
       a tap on the bit still showing — brings it home. */
    if (menuOpen || menuSpring.running) {
      const g = grab('menu');
      const drag = panelDrag('menu', g.base, g.caught, false);
      return {
        maybe: () => true,
        decide: (dx, dy) => Math.abs(dx) > Math.abs(dy),
        ...drag,
        abort: () => settleMenu(false, g.base, 0),
      };
    }
    const t = e.changedTouches[0];
    if (t.clientY > window.innerHeight - HOME_ZONE) return null;
    const target = e.target as Element;
    /* The shortcut panel and its dim area handle their own swipe down
       (ShortcutBar binds them). */
    if (!(target instanceof Element) || target.closest('.shTop, .shBar, .shBarScrim')) return null;
    const bar = barCtl.current;

    const sideways = ownsSideways(target, chatCol.current);
    /* Rail open: a swipe right on the chat closes it; nothing else sideways.
       The chat itself (scroll, type, send) is untouched. Caught at decide,
       not on touchstart: most touches on the chat are taps and scrolls. */
    if (railOpen && !room) {
      if (sideways) return null;
      let drag: Pick<TouchGesture, 'move' | 'end' | 'abort'> | null = null;
      return {
        maybe: (dx, dy) => dx > 0 && dx > Math.abs(dy),
        decide: (dx, dy) => {
          if (!(Math.abs(dx) >= Math.abs(dy) * 1.2 && dx > 0)) return false;
          const g = grab('rail');
          drag = panelDrag('rail', g.base, false, false);
          return true;
        },
        move: (dx, dy) => drag?.move(dx, dy),
        end: (dx, dy, vx, vy, c) => drag?.end(dx, dy, vx, vy, c),
      };
    }
    const field = !!target.closest('input, textarea, select, [contenteditable="true"]');
    const sc = chatCol.current?.querySelector<HTMLElement>('.chatScroll') ?? null;
    const inner = scrollerOf(target, chatCol.current);
    /* Up is ours only when nothing under the finger can scroll further down. */
    const upOk = !barOpen && !!bar && !field && atBottom(sc) && atBottom(inner);
    let mode: 'panel' | 'bar' | null = null;
    let drag: Pick<TouchGesture, 'move' | 'end' | 'abort'> | null = null;
    return {
      maybe: (dx, dy) => upOk && dy < 0 && -dy >= Math.abs(dx),
      decide: (dx, dy) => {
        if (Math.abs(dx) >= Math.abs(dy) * 1.2) {
          if (sideways) return false;
          const which = dx > 0 ? 'menu' : 'rail';
          /* A swipe toward the menu or the rail takes the keyboard down the
             moment it starts, so the page is at its full-screen layout for
             the whole slide (his ask, Dec 28). */
          if (which === 'menu' || !railDocks()) dropKeyboard(chatCol.current);
          const g = grab(which);
          drag = panelDrag(which, g.base, false, true);
          mode = 'panel';
          if (barOpen) setBarOpen(false);
          return true;
        }
        if (upOk && dy < 0 && -dy > Math.abs(dx)) {
          mode = 'bar';
          return true;
        }
        return false;
      },
      move: (dx, dy) => {
        if (mode === 'panel') drag?.move(dx, dy);
        else if (bar) bar.drag(Math.max(0, -dy));
      },
      end: (dx, dy, vx, vy, cancelled) => {
        if (mode === 'panel') drag?.end(dx, dy, vx, vy, cancelled);
        else if (bar) bar.release(Math.max(0, -dy), vy, cancelled);
      },
    };
  };

  /* Swipe left anywhere on the menu page (over its lists too) to bring the
     card back: it comes in from the right edge, 1:1 with the finger. A card
     still moving is caught where it is the moment the finger lands, and then
     either way is the finger's; at rest only a leftward swipe is ours, so the
     lists scroll freely. */
  const menuGesture = (e: TouchEvent): TouchGesture | null => {
    if ((!menuOpen && !menuSpring.running) || stack.length) return null;
    const target = e.target as Element;
    if (target instanceof Element && target.closest('input') && target.closest('input') === document.activeElement) return null;
    const g = grab('menu');
    const ours = (dx: number, dy: number) => (g.caught || dx < 0) && Math.abs(dx) > Math.abs(dy);
    return {
      maybe: ours,
      decide: ours,
      ...panelDrag('menu', g.base, g.caught, false),
    };
  };
  const railGesture = (): TouchGesture | null => {
    if ((!railOpen && !railSpring.running) || room) return null;
    return railClose();
  };

  /* Never at rest part-way (Dec 28, his recording). If no finger holds the
     card or the rail and no spring moves it, but script last left it
     somewhere between its two ends, it springs to the nearer one. Checked
     when the page is hidden, loses focus or comes back (any live drag is
     ended first: the finger that went with the page isn't coming back), and
     shortly after every touch ends. */
  const settleStray = () => {
    if (fingerDown()) return;
    const c = cardAt.current;
    const w = cardW();
    if (!menuSpring.running && c !== null && c > 0.5 && c < w - 0.5) settleMenu(c > w / 2, c, 0);
    const r = railAt.current;
    if (!railSpring.running && r !== null && r > 0.002 && Math.abs(r - 1) > 0.002) {
      const rw = railW();
      settleRail(r > 0.5, r * rw, 0);
    }
  };
  const strayRef = useRef(settleStray);
  strayRef.current = settleStray;
  useEffect(() => {
    let timer = 0;
    const now = () => {
      cancelGestures();
      strayRef.current();
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => strayRef.current(), 450);
    };
    const onVis = () => now();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', now);
    window.addEventListener('pagehide', now);
    window.addEventListener('pageshow', now);
    window.addEventListener('touchend', later, true);
    window.addEventListener('touchcancel', later, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', now);
      window.removeEventListener('pagehide', now);
      window.removeEventListener('pageshow', now);
      window.removeEventListener('touchend', later, true);
      window.removeEventListener('touchcancel', later, true);
    };
  }, []);

  /* Bound once on the elements; each touch reads the latest state. */
  const gestures = useRef({ chatGesture, menuGesture, railGesture });
  gestures.current = { chatGesture, menuGesture, railGesture };
  useEffect(() => {
    const g = gestures;
    const offs: (() => void)[] = [];
    const chat = chatCol.current;
    if (chat) offs.push(bindTouch(chat, (e) => g.current.chatGesture(e)));
    const menu = menuEl.current;
    if (menu) offs.push(bindTouch(menu, (e) => g.current.menuGesture(e)));
    if (railEl.current) offs.push(bindTouch(railEl.current, () => g.current.railGesture()));
    return () => offs.forEach((f) => f());
  }, []);

  /* With the rail open on a phone, a tap anywhere outside it closes it (his
     ask, Dec 28). That tap is used up by the close, so it doesn't also press
     whatever sits under the finger. Scrolls and drags pass through; the
     wrench keeps its own toggle; the input bar keeps its own rule (a tap
     there closes the rail and brings up the keyboard). */
  useEffect(() => {
    if (!railOpen || railDocks() || menuOpen || room) return;
    let down: { x: number; y: number; t: number; ok: boolean } | null = null;
    const skip = (el: EventTarget | null) => {
      const n = el as Element | null;
      if (!n?.closest) return true;
      return !!(n.closest('.shRail') || n.closest('.chatFoot') || n.closest('[aria-label="Open the Console rail"]'));
    };
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now(), ok: !skip(e.target) };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || !d.ok) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || performance.now() - d.t > 600) return;
      document.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 400);
      setRailOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
    };
  }, [railOpen, menuOpen, room]);

  /* Escape closes the top-most thing, one at a time. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || settingsOpen || panelOpen) return;
      if (mnOpen()) return openMenu(null);
      if (room) return sheetStack.length ? sheetBack() : closeRoom();
      if (stack.length) return back();
      if (menuOpen) return setMenuOpen(false);
      if (railOpen) return setRailOpen(false);
      if (barOpen) return setBarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, panelOpen, room, sheetStack.length, stack.length, menuOpen, railOpen, barOpen, sheetBack, closeRoom, back]);

  /* Every open or close of a shell surface slides for MOVE_MS: mark the shell
     as moving for that long (drag.ts), from a tap as much as from a drag. Runs
     after the commit, before paint, so the solid bars are in place for the
     first frame of the slide. */
  const motionKey = `${menuOpen}|${railOpen}|${barOpen}|${room}|${sheetHeight}|${stack.length}|${leaving}|${sheetStack.length}`;
  const lastMotion = useRef(motionKey);
  useLayoutEffect(() => {
    if (lastMotion.current === motionKey) return;
    lastMotion.current = motionKey;
    settleMoving();
  }, [motionKey]);

  const appClass = ['shell', panelOpen ? 'panelOpen' : '', railOpen ? 'railOpen' : '', menuOpen ? 'menuOpen' : '', booting ? 'booting' : '', kbdOpen ? 'kbd-open' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <NavContext.Provider value={nav}>
      <div id="app" className={appClass}>
        {/* The menu comes first: it is the page underneath, and the chat card
            paints over it. */}
        <MenuPage
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          onNewChat={newChat}
          onPage={(page) => {
            setLeaving(false);
            setStack([{ page }]);
          }}
          onSettings={() => openSettings()}
          onOffice={() => {
            setMenuOpen(false);
            openPanel('context');
          }}
          currentThreadId={currentThreadId}
          onThreadPick={switchThread}
          onThreadDelete={removeThread}
          panelRef={menuEl}
        />
        <div className="col shChat" ref={chatCol} aria-hidden={menuOpen || undefined}>
          <header className="shTop">
            <button className="shIconBtn" onClick={() => { openMenu(null); setMenuOpen(true); }} aria-label="Open menu" aria-expanded={menuOpen}>
              {SH_ICONS.menu}
            </button>
            <div className="shTopT">
              <BrainTitle />
            </div>
            <button className="shIconBtn" onClick={() => { openMenu(null); setRailOpen((o) => !o); }} aria-label="Open the Console rail" aria-expanded={railOpen}>
              {SH_ICONS.tool}
            </button>
          </header>
          <main id="mn" className="tab-chat">
            <ChatScreen />
          </main>
          {/* The chat blurs a little under an open menu; a tap on it closes the menu. */}
          <div className="mnScrim" onClick={() => openMenu(null)} />
          <ShortcutBar
            ctl={barCtl}
            open={barOpen}
            setOpen={setBarOpen}
            active={roomFrom === 'bar' ? room : null}
            onPick={(k) => openRoom(k, 'bar')}
            onExtra={onBarExtra}
          />
        </div>

        <Office tab={tab} open={panelOpen} view={panelView} onView={setPanelView} onClose={closePanel} />

        <Rail
          open={railOpen}
          active={roomFrom === 'rail' ? room : null}
          onPick={(k) => openRoom(k, 'rail')}
          panelRef={railEl}
        />

        <PushPages stack={stack} leaving={leaving} onBack={back} onSwipedBack={swipedBack} />

        <RoomSheet
          room={room}
          height={sheetHeight}
          setHeight={setSheetHeight}
          stack={sheetStack}
          go={sheetGo}
          back={sheetBack}
          onClose={closeRoom}
        />

        <Settings open={settingsOpen} view={settingsView} onView={setSettingsView} onClose={() => setSettingsOpen(false)} notify={notify} />
        <BrainMenu />

        {/* `accept` is what puts Photo library / Take photo / Choose file on
            screen: that list is the OS picker, not a menu we draw. No accept
            filter — every file type goes to the Library. */}
        <input id="file-input" ref={fileRef} type="file" onChange={onFile} hidden />

        <Toast toast={toast} onDone={() => setToast(null)} />
      </div>
    </NavContext.Provider>
  );
}
