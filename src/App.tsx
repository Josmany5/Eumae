import { discardFresh } from './focus';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { flushSync } from 'react-dom';
import type { TabId } from './components/shell/tabs';
import Drawer from './components/shell/Drawer';
import AddSheet from './components/shell/AddSheet';
import Toast from './components/shell/Toast';
import Settings from './components/settings/Settings';
import SignIn from './components/SignIn';
import Office from './components/shell/Office';
import Rail from './components/shell/Rail';
import RoomSheet, { type SheetHeight, type SheetPage } from './components/shell/RoomSheet';
import PushPages, { SLIDE_MS } from './components/shell/PushPages';
import ShortcutBar, { type BarCtl, type BarExtra } from './components/shell/ShortcutBar';
import { ROOMS, SH_ICONS, type RoomKey } from './components/shell/rooms';
import { clamp, ownsSideways, reducedMotion, bindTouch, scrollerOf, atBottom, isWide, settleMoving, HOME_ZONE, type TouchGesture } from './components/shell/drag';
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
   One place, one class (`kbd-open` on `#app`), every screen benefits. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    const onResize = () => {
      if (!window.visualViewport) return;
      const shrink = document.documentElement.clientHeight - window.visualViewport.height;
      setOpen(shrink > 160);
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) {
        // Give the viewport a beat to shrink — Android reports late. The resize
        // handler corrects if this was optimistic.
        window.setTimeout(onResize, 120);
      }
    };
    const onFocusOut = () => setOpen(false);
    if (vv) vv.addEventListener('resize', onResize);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    onResize();
    return () => {
      if (vv) vv.removeEventListener('resize', onResize);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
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
     Chat is home base and always mounted. Over it, in order of height:
       the menu (left drawer) and the rail (right) — launchers;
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
  const [addOpen, setAddOpen] = useState(false);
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
  const openAdd = useCallback(() => setAddOpen(true), []);
  const setTurn = useCallback(
    (patch: Partial<Turn>) => setTurnState((t) => ({ ...t, ...patch })),
    [],
  );

  /** The one file input in the app. It lives here so every control that attaches
   *  opens the same node — the paperclip and the rail's "Attach an item" row
   *  today (§4.4). Two inputs would be two readers, and the last time a control
   *  grew a second door to one room that was the bug. */
  const fileRef = useRef<HTMLInputElement>(null);
  const pickFile = useCallback(() => fileRef.current?.click(), []);

  /* Attaching opens nothing but the panel's own list — it never opens the panel.
     That was the bug when the add door and the context door both landed in the
     same room: the panel is where you *read* what's attached, and attaching is
     not also a way to open it. */
  const attach = useCallback(
    (r: Ref) => {
      setAddOpen(false);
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
    [attach, notify],
  );

  /* ── Rooms (sheets) ── */
  const roomRef = useRef<RoomKey | null>(null);
  roomRef.current = room;
  const openRoom = useCallback((key: string, from: Origin = null) => {
    if (!ROOMS.some((r) => r.key === key)) return;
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
  const back = useCallback(() => {
    if (leavingRef.current) return;
    if (reducedMotion()) {
      setStack((s) => s.slice(0, -1));
      return;
    }
    leavingRef.current = true;
    setLeaving(true);
    window.setTimeout(() => {
      setStack((s) => s.slice(0, -1));
      setLeaving(false);
      leavingRef.current = false;
    }, SLIDE_MS);
  }, []);
  const swipedBack = useCallback(() => setStack((s) => s.slice(0, -1)), []);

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

  /* The `+` window's one page door: building a role, as a full page. */
  const onCreateRole = useCallback((name?: string) => {
    setStack([name ? { page: 'role', arg: name } : { page: 'role' }]);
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
    const fresh = createThread();
    setCurrentThreadId(fresh.id);
    setCurrentId(fresh.id);
    setThreads(getThreads());
    goTab('chat');
  }, [goTab]);

  const switchThread = useCallback((id: string) => {
    setCurrentThreadId(id);
    setCurrentId(id);
    setMenuOpen(false);
    goTab('chat');
  }, [goTab]);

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
     Swipe right on chat: the menu follows your finger. Swipe left: the rail.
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
  /* The rail is not "over" the chat: it sits in line, and the chat beside it
     keeps its gestures (a swipe right there closes the rail). */
  const anyOver = menuOpen || !!room || stack.length > 0 || settingsOpen || addOpen;

  const drawPanel = (el: HTMLElement | null, side: 'left' | 'right', p: number) => {
    if (!el) return;
    el.style.transform = `translate3d(${side === 'left' ? (p - 1) * 100 : (1 - p) * 100}%,0,0)`;
  };
  /* A scrim is its theme tint at opacity 1 (shell.css), so p is its opacity. */
  const drawScrim = (el: Element | null | undefined, p: number) => {
    if (el instanceof HTMLElement) el.style.opacity = String(p);
  };
  /* Push, don't cover: on a phone the chat column rides with the menu, 1:1
     with the finger, in pixels (the menu's own width). */
  const drawChatPush = (p: number) => {
    const el = chatCol.current;
    if (!el || isWide() || reducedMotion()) return;
    el.style.transform = `translate3d(${p * menuW()}px,0,0)`;
    /* An open rail is part of the workspace the menu pushes. */
    if (railOpen && railEl.current) railEl.current.style.transform = `translate3d(${p * menuW()}px,0,0)`;
  };
  const drawMenu = (p: number) => {
    drawPanel(menuEl.current, 'left', p);
    drawScrim(menuScrim(), p);
    drawChatPush(p);
  };
  /* Release: hand the menu back to its class. The class change and the inline
     style's removal land in the same frame, so the slide continues from where
     the finger left it, on the shell's one curve: no snap, no blink. */
  const settleMenu = (open: boolean) => {
    flushSync(() => setMenuOpen(open));
    clearDrawn(menuEl.current, menuScrim(), chatCol.current, railOpen ? railEl.current : null);
  };
  /* The inline rail's slide. The chat column's width changes once, at the
     start (narrowed before the rail slides in, widened under the rail before
     it slides out), and the rail itself only moves by transform. `room` is
     the width the chat keeps for the rail during this drag. */
  const drawRail = (p: number, room: boolean) => {
    drawPanel(railEl.current, 'right', p);
    const c = chatCol.current;
    if (c) c.style.marginRight = room ? `${railW()}px` : '0px';
  };
  const settleRail = (open: boolean) => {
    flushSync(() => setRailOpen(open));
    clearDrawn(railEl.current, chatCol.current);
  };
  /* Swipe the open rail back right, from the rail or from the chat beside it. */
  const railClose = (): TouchGesture => ({
    maybe: (dx, dy) => dx > 0 && dx > Math.abs(dy),
    decide: (dx, dy) => dx > 0 && dx > Math.abs(dy),
    move: (dx) => drawRail(clamp(1 - dx / railW(), 0, 1), false),
    end: (dx, _dy, vx, _vy, cancelled) => {
      const p = clamp(1 - dx / railW(), 0, 1);
      settleRail(cancelled || (p > 0.6 && vx < 0.4));
    },
  });
  const clearDrawn = (...els: (Element | null | undefined)[]) => {
    for (const el of els) if (el instanceof HTMLElement) el.removeAttribute('style');
  };
  const menuScrim = () => menuEl.current?.previousElementSibling;
  const menuW = () => menuEl.current?.offsetWidth || 300;
  const railW = () => railEl.current?.offsetWidth || 92;

  const chatGesture = (e: TouchEvent): TouchGesture | null => {
    if (anyOver) return null;
    const t = e.changedTouches[0];
    if (t.clientY > window.innerHeight - HOME_ZONE) return null;
    const target = e.target as Element;
    /* The shortcut panel and its dim area handle their own swipe down
       (ShortcutBar binds them). */
    if (!(target instanceof Element) || target.closest('.shTop, .shBar, .shBarScrim')) return null;
    const bar = barCtl.current;

    const sideways = ownsSideways(target, chatCol.current);
    /* Rail open: a swipe right on the chat closes it; nothing else sideways.
       The chat itself (scroll, type, send) is untouched. */
    if (railOpen && !room) {
      if (sideways) return null;
      const close = railClose();
      return { ...close, decide: (dx, dy) => Math.abs(dx) >= Math.abs(dy) * 1.2 && dx > 0 };
    }
    const field = !!target.closest('input, textarea, select, [contenteditable="true"]');
    const sc = chatCol.current?.querySelector<HTMLElement>('.chatScroll') ?? null;
    const inner = scrollerOf(target, chatCol.current);
    /* Up is ours only when nothing under the finger can scroll further down. */
    const upOk = !barOpen && !!bar && !field && atBottom(sc) && atBottom(inner);
    let mode: 'menu' | 'rail' | 'bar' | null = null;
    return {
      maybe: (dx, dy) => upOk && dy < 0 && -dy >= Math.abs(dx),
      decide: (dx, dy) => {
        if (Math.abs(dx) >= Math.abs(dy) * 1.2) {
          if (sideways) return false;
          mode = dx > 0 ? 'menu' : 'rail';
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
        if (mode === 'menu') {
          drawMenu(clamp(dx / menuW(), 0, 1));
        } else if (mode === 'rail') {
          drawRail(clamp(-dx / railW(), 0, 1), true);
        } else if (bar) {
          bar.drag(Math.max(0, -dy));
        }
      },
      end: (dx, dy, vx, vy, cancelled) => {
        if (mode === 'menu') {
          const p = clamp(dx / menuW(), 0, 1);
          settleMenu(!cancelled && ((p > 0.4 && vx > -0.3) || vx > 0.5));
        } else if (mode === 'rail') {
          const p = clamp(-dx / railW(), 0, 1);
          settleRail(!cancelled && ((p > 0.4 && vx < 0.3) || vx < -0.5));
        } else if (bar) {
          bar.release(Math.max(0, -dy), vy, cancelled);
        }
      },
    };
  };

  /* Swipe the menu back left, or the rail back right, to close it: anywhere on
     the panel (over its lists too) or on the dimmed chat beside it. The
     finger leads; release past the middle or with a flick and it closes. */
  const menuGesture = (e: TouchEvent): TouchGesture | null => {
    if (!menuOpen || stack.length) return null;
    const target = e.target as Element;
    if (target instanceof Element && target.closest('input') && target.closest('input') === document.activeElement) return null;
    return {
      maybe: (dx, dy) => dx < 0 && -dx > Math.abs(dy),
      decide: (dx, dy) => dx < 0 && -dx > Math.abs(dy),
      move: (dx) => drawMenu(clamp(1 + dx / menuW(), 0, 1)),
      end: (dx, _dy, vx, _vy, cancelled) => {
        const p = clamp(1 + dx / menuW(), 0, 1);
        settleMenu(cancelled || (p > 0.6 && vx > -0.4));
      },
    };
  };
  const railGesture = (): TouchGesture | null => {
    if (!railOpen || room) return null;
    return railClose();
  };

  /* Bound once on the elements; each touch reads the latest state. */
  const gestures = useRef({ chatGesture, menuGesture, railGesture });
  gestures.current = { chatGesture, menuGesture, railGesture };
  useEffect(() => {
    const g = gestures;
    const offs: (() => void)[] = [];
    const chat = chatCol.current;
    if (chat) offs.push(bindTouch(chat, (e) => g.current.chatGesture(e)));
    const menu = menuEl.current;
    const mScrim = menu?.previousElementSibling;
    if (menu) offs.push(bindTouch(menu, (e) => g.current.menuGesture(e)));
    if (mScrim instanceof HTMLElement) offs.push(bindTouch(mScrim, (e) => g.current.menuGesture(e)));
    if (railEl.current) offs.push(bindTouch(railEl.current, () => g.current.railGesture()));
    return () => offs.forEach((f) => f());
  }, []);

  /* Escape closes the top-most thing, one at a time. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || settingsOpen || addOpen || panelOpen) return;
      if (room) return sheetStack.length ? sheetBack() : closeRoom();
      if (stack.length) return back();
      if (menuOpen) return setMenuOpen(false);
      if (railOpen) return setRailOpen(false);
      if (barOpen) return setBarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, addOpen, panelOpen, room, sheetStack.length, stack.length, menuOpen, railOpen, barOpen, sheetBack, closeRoom, back]);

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
        <div className="col shChat" ref={chatCol}>
          <header className="shTop">
            <button className="shIconBtn" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen}>
              {SH_ICONS.menu}
            </button>
            <div className="shTopT" />
            <button className="shIconBtn" onClick={() => setRailOpen((o) => !o)} aria-label="Open the Console rail" aria-expanded={railOpen}>
              {SH_ICONS.tool}
            </button>
          </header>
          <main id="mn" className="tab-chat">
            <ChatScreen />
          </main>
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

        <Drawer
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
        <AddSheet open={addOpen} onClose={() => setAddOpen(false)} onCreateRole={onCreateRole} />

        {/* `accept` is what puts Photo library / Take photo / Choose file on
            screen: that list is the OS picker, not a menu we draw. No accept
            filter — every file type goes to the Library. */}
        <input id="file-input" ref={fileRef} type="file" onChange={onFile} hidden />

        <Toast toast={toast} onDone={() => setToast(null)} />
      </div>
    </NavContext.Provider>
  );
}
