import { useEffect, useState } from 'react';
import { copyText, loadTurnLog, turnReport, turnTime, type TurnRow } from '../../turnlog';

/* Eumae's log in Settings → Logs (2026-12-24): the owner's own turns, newest
 * first, each one tap away from every round, tool call and error, with Copy
 * for pasting into a chat. Shows nothing at all for an account the server does
 * not log — row-level security hands it no rows — so nobody else ever sees an
 * empty "Eumae's log" heading. Reads only after mount: Settings is also
 * rendered on the server, where there is no session. */

const DOT: Record<string, string> = { ok: 'ok', card: 'ok', refused: 'warn', slow: 'warn', too_many_rounds: 'warn', empty: 'bad', error: 'bad' };

export function TurnLog({ notify }: { notify: (msg: string) => void }) {
  const [rows, setRows] = useState<TurnRow[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void loadTurnLog().then((r) => {
      if (live) setRows(r);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!rows.length) return null;

  const copy = async (text: string, what: string) => {
    notify((await copyText(text)) ? `${what} copied` : 'Could not copy here');
  };

  return (
    <>
      <div className="s" style={{ marginTop: 16, fontWeight: 700 }}>Eumae’s log</div>
      <div className="btns">
        <button className="gho" onClick={() => void copy(rows.slice(0, 20).map(turnReport).join('\n\n---\n\n'), 'Last 20 turns')}>Copy last 20</button>
        <button className="gho" onClick={() => void loadTurnLog().then(setRows)}>Refresh</button>
      </div>
      <div className="card cardPad">
        {rows.map((r) => (
          <div className="hi" key={r.id}>
            <span className={`dt ${DOT[r.outcome ?? ''] ?? 'warn'}`} />
            <div className="s" style={{ flex: 1, minWidth: 0 }}>
              <div onClick={() => setOpen(open === r.id ? null : r.id)} style={{ cursor: 'pointer' }}>
                {r.message || '(no message)'}
                <div className="xs m">
                  {turnTime(r.at)} · {r.outcome} · {r.seconds} s · {r.model}
                </div>
              </div>
              {open === r.id ? (
                <>
                  <pre className="xs" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '8px 0' }}>{turnReport(r)}</pre>
                  <button className="gho" onClick={() => void copy(turnReport(r), 'Turn')}>Copy</button>
                </>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className="s m" style={{ marginTop: 8 }}>Your last 50 chat turns, as the server saw them. Only you can see these. Tap one for its steps.</div>
    </>
  );
}
