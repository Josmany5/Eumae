import { fmtListTime } from '../../stamp';
import { useEffect, useRef, useState, type Ref } from 'react';
import { getThreads, downloadThread } from '../../threads';
import { ItemMenu } from '../ItemMenu';
import { useNav } from '../../nav';
import { MENU_PAGES, SH_ICONS } from './rooms';
import { stag } from './spring';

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
}

/** A thread row. Tap opens the chat; press and hold (or right-click) opens
 *  its actions — Open, Rename, Export, Delete — the same ⋯ menu as everywhere.
 *  It has no sideways swipe of its own: a swipe left anywhere on the menu
 *  always closes the menu (his iPhone test, Dec 26). */
const HOLD_MS = 450;
function ThreadRow({
  thread: t,
  current,
  onPick,
  onDelete,
  onExport,
  onRename,
}: {
  thread: { id: string; title: string; updatedAt: number; from?: string; messages?: unknown[] };
  current: boolean;
  onPick: () => void;
  onDelete: () => void;
  onExport: () => void;
  onRename: (title: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const hold = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);
  const [pressing, setPressing] = useState(false);

  const openMenu = () => row.current?.querySelector<HTMLButtonElement>('.imBtn')?.click();
  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current);
    hold.current = 0;
    start.current = null;
    setPressing(false);
  };
  useEffect(() => cancelHold, []);

  return (
    <div
      ref={row}
      className={`drSwipe drRow${current ? ' on' : ''}${pressing ? ' pressing' : ''}`}
      onTouchStart={(e) => {
        if ((e.target as Element).closest('.imBtn') || e.touches.length > 1) return;
        held.current = false;
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        setPressing(true);
        hold.current = window.setTimeout(() => {
          hold.current = 0;
          held.current = true;
          setPressing(false);
          navigator.vibrate?.(10);
          openMenu();
        }, HOLD_MS);
      }}
      onTouchMove={(e) => {
        const s0 = start.current;
        if (!s0 || !hold.current) return;
        const p = e.touches[0];
        if (Math.abs(p.clientX - s0.x) + Math.abs(p.clientY - s0.y) > 10) cancelHold();
      }}
      onTouchEnd={(e) => {
        cancelHold();
        /* A hold that opened the menu isn't also a tap on the row. */
        if (held.current && e.cancelable) e.preventDefault();
      }}
      onTouchCancel={cancelHold}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!held.current) openMenu();
      }}
      onClick={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        onPick();
      }}
    >
      <span className="g">{t.title}</span>
      <span className="drDate">{fmtListTime(t.updatedAt)}</span>
      <ItemMenu
        name={t.title}
        open={onPick}
        rename={{ value: t.title, title: 'Rename chat', save: onRename }}
        extra={[{ label: 'Export', onClick: onExport }]}
        onDelete={onDelete}
      />
    </div>
  );
}

export default function Drawer({ open, onClose, onNewChat, onPage, onSettings, onOffice, currentThreadId, onThreadPick, onThreadDelete, panelRef }: DrawerProps) {
  /* Threads read fresh every time the drawer opens — App's cached copy goes
     stale when a title updates mid-chat (the 2026-10-10 stale list). */
  const [threads, setThreads] = useState<{ id: string; title: string; updatedAt: number; from?: string; messages?: unknown[] }[]>([]);
  /* App's list changes on delete, Undo and rename: follow it, reading fresh. */
  const { threads: appThreads, renameThread } = useNav();
  useEffect(() => {
    if (open) {
      setThreads(getThreads());
    }
  }, [open, appThreads]);
  /* Filters the list below as you type. Nothing is saved. */
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const shown = term ? threads.filter((t) => t.title.toLowerCase().includes(term)) : threads;

  return (
    <>
      <div className={`shScrim shMenuScrim${open ? ' open' : ''}`} onClick={onClose} />
      <nav ref={panelRef} className={`shMenu${open ? ' open' : ''}`} aria-label="Menu" aria-hidden={!open}>
        <div className="shMscroll">
          <button className="shMrow shMrowNew shStag" style={stag(0)} onClick={onNewChat}>
            {SH_ICONS.pencil}
            New chat
          </button>
          <label className="shSearch shStag" style={stag(1)}>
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
            {MENU_PAGES.map((p, i) => (
              <button key={p.page} className="shMrow shStag" style={stag(2 + i)} onClick={() => onPage(p.page)}>
                {p.icon}
                {p.label}
              </button>
            ))}
            <button className="shMrow shStag" style={stag(2 + MENU_PAGES.length)} onClick={() => onPage('search')}>
              {SH_ICONS.search}
              Search Eumae
            </button>
            <button className="shMrow shStag" style={stag(3 + MENU_PAGES.length)} onClick={onOffice}>
              {SH_ICONS.office}
              Eumae&apos;s office
            </button>
            <button className="shMrow shStag" style={stag(4 + MENU_PAGES.length)} onClick={onSettings}>
              {SH_ICONS.settings}
              Settings
            </button>
          </div>
          <p className="shMhead shStag" style={stag(8)}>Recent chats</p>
          <div className="shThreads shStag" style={stag(8)}>
            {shown.length === 0 ? (
              <div className="dr ghost">
                <span className="g">{term ? 'No chats match' : 'No chats yet'}</span>
              </div>
            ) : (
              shown.map((t) => (
                <ThreadRow
                  key={t.id}
                  thread={t}
                  current={t.id === currentThreadId}
                  onPick={() => onThreadPick?.(t.id)}
                  onDelete={() => onThreadDelete?.(t.id)}
                  onExport={() => downloadThread(t.id)}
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
