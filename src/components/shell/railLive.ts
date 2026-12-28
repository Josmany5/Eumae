import { useEffect, useState } from 'react';
import { getTasks } from '../../tasks';
import { dayEvents, mins, ymd } from '../../events';
import { hasEnded } from '../../due';
import { appNow } from '../../clock';
import { onStoreWrite } from '../../storage';

/* The rail's live labels (his call, Dec 27): read from the same stores the
 * Tasks, Calendar and Today rooms read — nothing new is stored anywhere.
 *
 *   Tasks    — how many tasks are open (not done).
 *   Calendar — the next event today: "Now" while one is on, "20m" under an
 *              hour away, "2h" up to five hours, else its start time. Hidden
 *              when nothing else happens today.
 *   Today    — what is left today: open tasks due today or overdue, plus
 *              today's events that haven't ended. */

export interface RailLive {
  tasks: number;
  cal: string | null;
  /** Which event `cal` is about: a pulse means a different next event, not
   *  the countdown ticking down a minute. */
  calKey: string | null;
  today: number;
}

/** "14:30" → "2:30 PM", "9:00" → "9 AM". */
function clockLabel(tm: string): string {
  const m = mins(tm);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h % 12 || 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

export function railLive(now: Date = appNow()): RailLive {
  const today = ymd(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const tasks = getTasks();
  const open = tasks.filter((t) => !t.d);
  const events = dayEvents(today);
  const left = events.filter((e) => !hasEnded(e, today, now));

  let cal: string | null = null;
  let calKey: string | null = null;
  const timed = left.filter((e) => !e.allDay && mins(e.tm) < 24 * 60);
  for (const e of timed) {
    const start = mins(e.tm);
    calKey = `${e.id ?? ''}|${e.tm}|${e.t}`;
    if (start <= nowMin) {
      cal = 'Now';
      break;
    }
    const wait = start - nowMin;
    cal = wait < 60 ? `${wait}m` : wait <= 5 * 60 ? `${Math.floor(wait / 60)}h` : clockLabel(e.tm);
    break;
  }

  const dueToday = open.filter((t) => !!t.due && t.due <= today).length;
  return { tasks: open.length, cal, calKey, today: dueToday + left.length };
}

/** The live labels, kept current while `on`: recomputed whenever the task or
 *  event store is written (an edit here, a sync from the server, Eumae adding
 *  something in chat) and every 30 seconds for the clock. */
export function useRailLive(on: boolean): RailLive {
  const [live, setLive] = useState<RailLive>(() => railLive());
  /* The stores are read on every write even while the rail is shut, so it
     opens on current numbers; the clock only ticks while it is open. */
  useEffect(() => {
    const update = () =>
      setLive((prev) => {
        const next = railLive();
        return prev.tasks === next.tasks && prev.cal === next.cal && prev.calKey === next.calKey && prev.today === next.today ? prev : next;
      });
    update();
    const off = onStoreWrite((key) => {
      if (key === 'eumae:tasks' || key === 'eumae:events') update();
    });
    const tick = on ? window.setInterval(update, 30_000) : 0;
    return () => {
      off();
      if (tick) window.clearInterval(tick);
    };
  }, [on]);
  return live;
}
