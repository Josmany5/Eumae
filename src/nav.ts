import { createContext, useContext } from 'react';
import type { Thread } from './threads';
import type { TabId } from './components/shell/tabs';

/** The right panel's three readings, one panel rather than three.
 *
 *  Context is what is in play on this conversation, Activity is what has
 *  actually happened (the log in src/log.ts), Studio is what came out of it.
 *  Context and Activity have real data today; Studio stays an honest empty
 *  until an artifact exists to show. Studio absorbed the old Code and Preview
 *  readings — two tabs holding two versions of nothing, with no artifact
 *  between them. */
export type PanelView =
  | 'eumae' | 'context' | 'sandbox' | 'desk' | 'logbook' | 'item';

export const PANEL_VIEWS: PanelView[] = [
  'eumae', 'context', 'sandbox', 'desk', 'logbook', 'item',
];

/** A reference attached to this conversation — the mockup's `S.refs` entry. It
 *  lives with the chat's other state rather than in the panel that draws it:
 *  App holds the list, the panel lists it, and the request built when a message
 *  is sent carries it (src/request.ts). */
export interface Ref {
  label: string;
  icon: string;
  /** The upload id in IndexedDB (see src/uploads.ts), when the reference is
   *  something you can look at — the photo the paperclip read. The bytes are
   *  looked up with `uploadData(id)` at send-time and preview-time, never
   *  stored here: a data URL is megabytes, an id is a few characters, and this
   *  list is saved with the thread (§4.15). The mockup shows the same thumbnail
   *  in its attach chip (line 1664), so a photo reads as a photo and not as a
   *  filename. */
  uploadId?: string;
  /** A data URL, kept in memory only for the live preview — the thumbnail in
   *  the composer and the panel while the ref is attached. Never saved: `saveNow`
   *  strips it before the thread is written, and old threads carrying `url`
   *  still render (ChatScreen reads either). */
  url?: string;
  /** Text Eumae reads with the next message: an item added from the office's
   *  Context tab (a note, task, event, project or Library file). */
  ctx?: string;
}

/** How Eumae answers on this chat. The mockup keeps these five in module scope
 *  (`MODE`, `ROLE9`, `SKS9`, `THINK9`, `MODEL9` — line 1280) and shows them in
 *  two places: the `+` menu sets them, the chip above the input reads them back.
 *  Both ends render from here, so the two can't disagree.
 *
 *  `role: ''` is the mockup's "Default" (line 1284 tests `ROLE9 || "Default"`),
 *  and an empty `skill` means none is picked. */
export type Mode = 'Ask' | 'Build' | 'Learn';
export type Thinking = 'Quick' | 'Balanced' | 'Deep';
export type Model = 'Auto' | 'Fast' | 'Best';

export interface Turn {
  mode: Mode;
  role: string;
  skill: string;
  thinking: Thinking;
  model: Model;
}

/** The mockup's opening state, verbatim. */
export const DEFAULT_TURN: Turn = {
  mode: 'Ask',
  role: '',
  skill: '',
  thinking: 'Balanced',
  model: 'Auto',
};

/**
 * The shell's navigation stack — the mockup's `pageSt` + `goPage` + `pageBack`.
 *
 *   go('tasks')    push a full page (inside a sheet, a page inside the sheet)
 *   back()         pop it
 *   goTab('chat')  back to chat — closes pages and sheets
 *
 * Pages register in src/pages/index.tsx. Any screen or page can reach this
 * with useNav(), so nothing has to be prop-drilled through the shell.
 *
 * The panel rides along here rather than in App state so its two doorways — the
 * rail header and the phone header — can each reach it without App threading a
 * prop through every one of them. The composer's context button was a third
 * until it was retired: the mockup's composer row has no such control.
 */
/** Optional extras on a toast. `undo` puts an Undo button in it: the caller
 *  snapshots its store before deleting and hands back the restore. */
export interface NotifyOpts {
  undo?: () => void;
}

/** What App holds while a toast is up. `id` restarts the timer for a repeat. */
export interface ToastMsg {
  msg: string;
  undo?: () => void;
  id: number;
}

export interface Nav {
  go: (page: string, arg?: unknown) => void;
  back: () => void;
  depth: number;
  goTab: (tab: TabId) => void;
  openSettings: (view?: string) => void;
  /** Open one of the rail's rooms as its sheet: 'desk', 'today', 'tasks',
   *  'cal', 'notes', 'goals', 'projects' or 'flows' (shell/rooms.tsx). */
  openRoom: (key: string) => void;

  /** Say something small and short-lived — the mockup's one global `toast()`,
   *  which it reaches for from everywhere. App owns the one that exists; the mic
   *  is its newest caller, and it has two sentences it must be able to say
   *  ("Voice typing is not available in this browser.", "Voice stopped. Tap the
   *  mic to start again." — 1789, 1777), neither of which can be silent. */
  notify: (message: string, opts?: NotifyOpts) => void;

  /** Right panel. `openPanel` sets the view as it opens, so a doorway can point
   *  straight at the reading it means instead of opening on whatever was last
   *  looked at. */
  panelOpen: boolean;
  panelView: PanelView;
  togglePanel: () => void;
  openPanel: (view?: PanelView) => void;
  closePanel: () => void;

  /** The composer's `+` window — the mockup's `plusSh()`, "Add to this chat".
   *  This is the chat's one setup door: Mode, Role, Skill, Thinking, Model, and
   *  nothing else since Phase 5 (§4.13). What is already attached is read back in
   *  the panel's Context view, not here — the paperclip is what brings a file
   *  in. */
  openAdd: () => void;

  /** What is attached to this chat. Written by App — the one file input and the
   *  panel's detach button — and read by the panel that lists it and by the
   *  request a sent message becomes (src/request.ts). The panel used to be
   *  handed this list as a prop; it reads it here instead, because the send path
   *  is a second reader that no prop can reach. */
  refs: Ref[];
  attach: (r: Ref) => void;
  detach: (label: string) => void;
  /** Empty the composer after a send — attachments belong to the message that
   *  carried them, not to the conversation. The panel keeps its own history. */
  clearRefs: () => void;

  /** How this chat answers. Set by that menu, read back by the chip above the
   *  input — the two ends of one piece of state, so it lives with both. */
  turn: Turn;
  setTurn: (patch: Partial<Turn>) => void;

  /** Opens the file input, which App renders once. It sits here rather than in
   *  the composer because more than one control has to open the *same* input —
   *  the paperclip and the rail's "Attach an item" row (§4.4). Two pickers would
   *  be two readers, and the last time a control grew a second door to the same
   *  room was the bug. */
  pickFile: () => void;

  /** Chat threads — owned by App so the drawer ("New chat", "Recent chats")
   *  and the chat screen read the same state. */
  threads: Thread[];
  currentThreadId: string | null;
  newChat: () => void;
  switchThread: (id: string) => void;
  /** Deletes without asking; the toast carries Undo. */
  removeThread: (id: string) => void;
  renameThread: (id: string, title: string) => void;
}

export const NavContext = createContext<Nav>({
  go: () => {},
  back: () => {},
  depth: 0,
  goTab: () => {},
  openSettings: (_view?: string) => {},
  openRoom: () => {},
  notify: () => {},
  panelOpen: false,
  panelView: 'context',
  togglePanel: () => {},
  openPanel: () => {},
  closePanel: () => {},
  openAdd: () => {},
  refs: [],
  attach: () => {},
  detach: () => {},
  clearRefs: () => {},
  turn: DEFAULT_TURN,
  setTurn: () => {},
  pickFile: () => {},
  threads: [],
  currentThreadId: null,
  newChat: () => {},
  switchThread: () => {},
  removeThread: () => {},
  renameThread: () => {},
});

export function useNav(): Nav {
  return useContext(NavContext);
}
