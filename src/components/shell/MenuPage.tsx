/* The menu: a page underneath the chat (Dec 28).
 *
 * Not a drawer any more. The menu is laid out full screen behind the chat the
 * whole time and never moves; the chat is one card on top of it, and opening
 * the menu slides that card off to the right (App draws the motion, and the
 * slight rise of this page as the card leaves). Eumae's own menu, unchanged in
 * what it holds: New chat, search, the pages, the office, Settings, recent
 * chats. Spacious rows with no boxes. The ✕ at the top right, where the chat
 * left, brings the card back; so does a swipe left anywhere here. */

import { fmtListTime } from '../../stamp';
import { useEffect, useRef, useState, type Ref } from 'react';
import { getThreads, downloadThread } from '../../threads';
import { ItemMenu } from '../ItemMenu';
import { useNav } from '../../nav';
import { MENU_PAGES, SH_ICONS } from './rooms';

interface MenuPageProps {
  open: boolean;
  /** Back to the chat: the card comes in from the right. */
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
  /** The page element, for the shell's swipe-to-close and its rise. */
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

export default function MenuPage({ open, onClose, onNewChat, onPage, onSettings, onOffice, currentThreadId, onThreadPick, onThreadDelete, panelRef }: MenuPageProps) {
  /* Threads read fresh whenever the menu opens or closes — App's cached copy
     goes stale when a title updates mid-chat (the 2026-10-10 stale list).
     Read on mount too: the page is already uncovered while a finger drags
     the card, before the menu counts as open. */
  const [threads, setThreads] = useState(getThreads);
  /* App's list changes on delete, Undo and rename: follow it, reading fresh. */
  const { threads: appThreads, renameThread } = useNav();
  useEffect(() => {
    setThreads(getThreads());
  }, [open, appThreads]);
  /* Filters the list below as you type. Nothing is saved. */
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const shown = term ? threads.filter((t) => t.title.toLowerCase().includes(term)) : threads;
  /* Out of the tab order while the card covers it. */
  const tab = open ? 0 : -1;

  return (
    <nav ref={panelRef} className={`shMenu${open ? ' open' : ''}`} aria-label="Menu" aria-hidden={!open}>
      <div className="shMpage">
        <div className="shMscroll">
          <div className="shMtop">
            <button className="shMrow shMrowNew" onClick={onNewChat} tabIndex={tab}>
              {SH_ICONS.pencil}
              New chat
            </button>
            <button className="shIconBtn shMclose" onClick={onClose} aria-label="Close menu" tabIndex={tab}>
              {SH_ICONS.x}
            </button>
          </div>
          <label className="shSearch">
            {SH_ICONS.search}
            <input
              id="menu-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              tabIndex={tab}
            />
          </label>
          <div className="shMgroup">
            {MENU_PAGES.map((p) => (
              <button key={p.page} className="shMrow" onClick={() => onPage(p.page)} tabIndex={tab}>
                {p.icon}
                {p.label}
              </button>
            ))}
            <button className="shMrow" onClick={() => onPage('search')} tabIndex={tab}>
              {SH_ICONS.search}
              Search Eumae
            </button>
            <button className="shMrow" onClick={onOffice} tabIndex={tab}>
              {SH_ICONS.office}
              Eumae&apos;s office
            </button>
            <button className="shMrow" onClick={onSettings} tabIndex={tab}>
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
      </div>
    </nav>
  );
}
