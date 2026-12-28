import { useEffect, useRef, type Ref } from 'react';
import { stag } from './spring';
import { ROOMS, type RoomKey } from './rooms';
import { useRailLive, type RailLive } from './railLive';

interface RailProps {
  open: boolean;
  /** The room whose sheet is up, if it came from here: drawn as active. */
  active: RoomKey | null;
  onPick: (key: RoomKey) => void;
  panelRef?: Ref<HTMLElement>;
}

/** What each live room shows: a count badge on the icon, a short line under
 *  the label, and the value whose change earns a pulse. */
function liveOf(key: RoomKey, live: RailLive): { badge?: string; sub?: string; said?: string; pulse?: string | number | null } {
  if (key === 'tasks') {
    return { badge: live.tasks ? String(Math.min(live.tasks, 99)) : undefined, said: live.tasks ? `${live.tasks} open` : undefined, pulse: live.tasks };
  }
  if (key === 'cal') {
    return { sub: live.cal ?? undefined, said: live.cal ? `next ${live.cal === 'Now' ? 'now' : live.cal}` : undefined, pulse: live.calKey };
  }
  if (key === 'today') {
    return { sub: live.today ? `${live.today} left` : undefined, said: live.today ? `${live.today} left today` : undefined, pulse: live.today };
  }
  return {};
}

const PULSE_MS = 1100;

/** The right rail (his call, Dec 27): the wrench, or a swipe left from chat.
 *  On a phone it is a short rounded panel over the chat body, as tall as its
 *  rows and centred between the header and the composer (Dec 28); the
 *  messages slide left under it as one block and the composer never changes. No dim, and the chat
 *  stays usable around it (type, scroll, send). Wide screens dock it beside
 *  the chat. Desk first, then the Console rooms;
 *  each opens its room full screen and the rail stays put underneath. Tasks,
 *  Calendar and Today carry live labels, and an item gives a soft one-shot
 *  pulse when its number or next event changes while the rail is open. */
export default function Rail({ open, active, onPick, panelRef }: RailProps) {
  const live = useRailLive(open);
  const boxes = useRef<Partial<Record<RoomKey, HTMLElement | null>>>({});
  const seen = useRef<Partial<Record<RoomKey, string | number | null | undefined>>>({});
  /* When the rail last opened: the first reading after that is a baseline. */
  const openedAt = useRef(0);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) openedAt.current = performance.now();
  wasOpen.current = open;

  useEffect(() => {
    for (const r of ROOMS) {
      const v = liveOf(r.key, live).pulse;
      const before = seen.current[r.key];
      seen.current[r.key] = v;
      /* Only a change seen while the rail was already open pulses: opening
         the rail onto new numbers is just reading them. */
      if (!open || performance.now() - openedAt.current < 400 || before === v || v === undefined) continue;
      const el = boxes.current[r.key];
      if (!el) continue;
      el.classList.remove('pulse');
      void el.offsetWidth; // restart the one-shot animation
      el.classList.add('pulse');
      window.setTimeout(() => el.classList.remove('pulse'), PULSE_MS);
    }
  }, [live, open]);

  return (
    <nav ref={panelRef} className={`shRail${open ? ' open' : ''}`} aria-label="Console" aria-hidden={!open}>
      <div className="shRscroll">
      <p className="shRlabel shStag" style={stag(0)}>
        Console
      </p>
      {ROOMS.map((r, i) => {
        const l = liveOf(r.key, live);
        return (
          <div key={r.key} className="shRslot shStag" style={stag(i + 1)}>
            <button
              className={'shRitem' + (r.key === 'desk' ? ' shRitemDesk' : '') + (active === r.key ? ' active' : '')}
              onClick={() => onPick(r.key)}
              tabIndex={open ? 0 : -1}
              aria-label={l.said ? `${r.label}, ${l.said}` : r.label}
            >
              <span className="shRbox" ref={(el) => void (boxes.current[r.key] = el)}>
                {r.icon}
                {l.badge ? (
                  <span className="shRbadge" aria-hidden="true">
                    {l.badge}
                  </span>
                ) : null}
              </span>
              <span className="shRname">{r.label}</span>
              {l.sub ? (
                <span className="shRsub" aria-hidden="true">
                  {l.sub}
                </span>
              ) : null}
            </button>
            {r.key === 'desk' ? <span className="shRdiv" /> : null}
          </div>
        );
      })}
      </div>
    </nav>
  );
}
