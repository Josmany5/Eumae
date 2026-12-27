import { useState } from 'react';
import { useNav } from '../nav';
import { Icon } from '../components/shell/icons';
import { ROOMS } from '../components/shell/rooms';

const ICON: Record<string, string> = { desk: 'clk', today: 'clk', tasks: 'chk', cal: 'cal', notes: 'doc', goals: 'str', projects: 'fol', flows: 'zap' };

/**
 * The first real sub-page, and the proof that the back button works.
 *
 * It searches the app's genuine destinations — not mock rows. It grows for
 * free: add a room to the rail (shell/rooms.tsx) and it shows up here.
 */
interface Dest {
  id: string;
  label: string;
  kind: 'Chat' | 'Console' | 'Settings';
  icon: string;
}

const DESTS: Dest[] = [
  { id: 'chat', label: 'Chat', kind: 'Chat', icon: 'chat' },
  ...ROOMS.map((r): Dest => ({ id: r.key, label: r.label, kind: 'Console', icon: ICON[r.key] ?? 'clk' })),
  { id: 'settings', label: 'Settings', kind: 'Settings', icon: 'gear' },
];

export default function SearchPage() {
  const nav = useNav();
  const [q, setQ] = useState('');

  const term = q.trim().toLowerCase();
  const hits = term ? DESTS.filter((d) => d.label.toLowerCase().includes(term)) : DESTS;

  const open = (d: Dest) => {
    if (d.kind === 'Settings') {
      nav.openSettings();
    } else if (d.kind === 'Chat') {
      nav.goTab('chat');
    } else {
      nav.openRoom(d.id);
    }
  };

  return (
    <div className="page">
      <input
        id="search-input"
        autoFocus
        className="sinput"
        placeholder="Search Eumae"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      {hits.length === 0 ? (
        <div className="empty">Nothing matches &ldquo;{q.trim()}&rdquo;.</div>
      ) : (
        <div className="sg">
          {hits.map((d) => (
            <button key={d.id} className="sr" onClick={() => open(d)}>
              <Icon name={d.icon} />
              <span className="g">{d.label}</span>
              <span className="v">{d.kind}</span>
            </button>
          ))}
        </div>
      )}

      <p className="note">Results grow as pages land — these are the app&rsquo;s real destinations.</p>
    </div>
  );
}