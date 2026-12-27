import { fmtListTime } from '../../stamp';
import { useEffect, useRef, useState, type Ref } from 'react';
import { getThreads, downloadThread } from '../../threads';
import { ItemMenu } from '../ItemMenu';
import { useNav } from '../../nav';
import { MENU_PAGES, SH_ICONS } from './rooms';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  onNewChat: () => void;
  /** A full page from the menu (a key in PAGES): it slides in over the menu. */
  onPage: (page: string) => void;
  onSettings: () => void;
  /** Eumae's office on this chat (attached items, Sandbox). */
  onOffice: () => void;
  currentThreadId?: string | null;
  onThreadPick?: (id: string) => void;
  onThreadDelete?: (id: string) => void;
  /** The drawer element, for the shell's drag-to-open. */
  panelRef?: Ref<HTMLElement>;
  /** Pointer-down on the drawer, for drag-to-close. */
  onPointerDown?: (e: React.PointerEvent) => void;
}

/** A thread row that swipes left to reveal Delete and Export. */
function SwipeRow({
  thread: t,
  current,
  open,
  onOpen,
  onClose,
  onPick,
  onDelete,
  onExport,
  onRename,
}: {
  thread: { id: string; title: string; updatedAt: number; from?: string; messages?: unknown[] };
  current: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onPick: () => void;
  onDelete: () => void;
  onExport: () => void;
  onRename: (title: string) => void;
}) {
  const startX = useRef(0);
  const liveDx = useRef(0);
  const [shownDx, setShownDx] = useState(0);
  const [dragging, setDragging] = useState(false);

  const onTouchStart = (e: React.TouchEvent) => {
    startX.current = e.touches[0].clientX;
    liveDx.current = 0;
    setDragging(true);
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const delta = e.touches[0].clientX - startX.current;
    liveDx.current = delta < 0 ? Math.max(delta, -140) : 0;
    setShownDx(liveDx.current);
  };
  const onTouchEnd = () => {
    setDragging(false);
    if (liveDx.current < -60) onOpen();
    else onClose();
    liveDx.current = 0;
    setShownDx(0);
  };

  return (
    <div className="swipeRow" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <div className="swipeActions">
        <button className="swExp" onClick={onExport} aria-label="Export chat">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          </svg>
        </button>
        <button className="swDel" onClick={onDelete} aria-label="Delete chat">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6" />
          </svg>
        </button>
      </div>
      <div
        className={`drSwipe${current ? ' on' : ''}`}
        style={{
          transform: open ? 'translateX(-140px)' : shownDx ? `translateX(${shownDx}px)` : undefined,
          transition: dragging ? 'none' : undefined,
        }}
        onClick={() => {
          if (open) onClose();
          else onPick();
        }}
      >
        <span className="g">{t.title}</span>
        <span className="drDate">
          {fmtListTime(t.updatedAt)}
        </span>
        <ItemMenu
          name={t.title}
          open={onPick}
          rename={{ value: t.title, title: 'Rename chat', save: onRename }}
          extra={[{ label: 'Export', onClick: onExport }]}
          onDelete={onDelete}
        />
      </div>
    </div>
  );
}

export default function Drawer({ open, onClose, onNewChat, onPage, onSettings, onOffice, currentThreadId, onThreadPick, onThreadDelete, panelRef, onPointerDown }: DrawerProps) {
  /* Threads read fresh every time the drawer opens — App's cached copy goes
     stale when a title updates mid-chat (the 2026-10-10 stale list). */
  const [threads, setThreads] = useState<{ id: string; title: string; updatedAt: number; from?: string; messages?: unknown[] }[]>([]);
  const [openRow, setOpenRow] = useState<string | null>(null);
  /* App's list changes on delete, Undo and rename: follow it, reading fresh. */
  const { threads: appThreads, renameThread } = useNav();
  useEffect(() => {
    if (open) {
      setThreads(getThreads());
      setOpenRow(null);
    }
  }, [open, appThreads]);
  /* Filters the list below as you type. Nothing is saved. */
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const shown = term ? threads.filter((t) => t.title.toLowerCase().includes(term)) : threads;

  return (
    <>
      <div className={`shScrim shMenuScrim${open ? ' open' : ''}`} onClick={onClose} />
      <nav ref={panelRef} className={`shMenu${open ? ' open' : ''}`} aria-label="Menu" aria-hidden={!open} onPointerDown={onPointerDown}>
        <div className="shMscroll">
          <button className="shMrow shMrowNew" onClick={onNewChat}>
            {SH_ICONS.pencil}
            New chat
          </button>
          <label className="shSearch">
            {SH_ICONS.search}
            <input
              id="drawer-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
            />
          </label>
          <div className="shSep" />
          <div className="shMgroup">
            {MENU_PAGES.map((p) => (
              <button key={p.page} className="shMrow" onClick={() => onPage(p.page)}>
                {p.icon}
                {p.label}
              </button>
            ))}
            <button className="shMrow" onClick={() => onPage('search')}>
              {SH_ICONS.search}
              Search Eumae
            </button>
            <button className="shMrow" onClick={onOffice}>
              {SH_ICONS.office}
              Eumae&apos;s office
            </button>
            <button className="shMrow" onClick={onSettings}>
              {SH_ICONS.settings}
              Settings
            </button>
          </div>
          <p className="shMhead">Recent chats</p>
          <div className="shThreads">
            {shown.length === 0 ? (
              <div className="dr ghost">
                <span className="g">{term ? 'No chats match' : 'No chats yet'}</span>
              </div>
            ) : (
              shown.map((t) => (
                <SwipeRow
                  key={t.id}
                  thread={t}
                  current={t.id === currentThreadId}
                  open={openRow === t.id}
                  onOpen={() => setOpenRow(t.id)}
                  onClose={() => setOpenRow(null)}
                  onPick={() => onThreadPick?.(t.id)}
                  onDelete={() => {
                    setOpenRow(null);
                    onThreadDelete?.(t.id);
                  }}
                  onExport={() => {
                    downloadThread(t.id);
                    setOpenRow(null);
                  }}
                  onRename={(title) => renameThread(t.id, title)}
                />
              ))
            )}
          </div>
        </div>
      </nav>
    </>
  );
}
