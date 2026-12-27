import type { Ref } from 'react';
import { ROOMS, type RoomKey } from './rooms';

interface RailProps {
  open: boolean;
  /** The room whose sheet is up, if it came from here: drawn as active. */
  active: RoomKey | null;
  onPick: (key: RoomKey) => void;
  onClose: () => void;
  panelRef?: Ref<HTMLElement>;
  scrimRef?: Ref<HTMLDivElement>;
  onPointerDown?: (e: React.PointerEvent) => void;
}

/** The right rail: the wrench, or a swipe left from chat. Desk first, then the
 *  Console rooms; each opens its sheet and the rail stays underneath, so
 *  closing the sheet lands you back here. */
export default function Rail({ open, active, onPick, onClose, panelRef, scrimRef, onPointerDown }: RailProps) {
  return (
    <>
      <div ref={scrimRef} className={`shScrim shRailScrim${open ? ' open' : ''}`} onClick={onClose} />
      <nav ref={panelRef} className={`shRail${open ? ' open' : ''}`} aria-label="Console" aria-hidden={!open} onPointerDown={onPointerDown}>
        <p className="shRlabel">Console</p>
        {ROOMS.map((r) => (
          <div key={r.key} className="shRslot">
            <button
              className={'shRitem' + (r.key === 'desk' ? ' shRitemDesk' : '') + (active === r.key ? ' active' : '')}
              onClick={() => onPick(r.key)}
              tabIndex={open ? 0 : -1}
            >
              <span className="shRbox">{r.icon}</span>
              {r.label}
            </button>
            {r.key === 'desk' ? <span className="shRdiv" /> : null}
          </div>
        ))}
      </nav>
    </>
  );
}
