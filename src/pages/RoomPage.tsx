import type { PageProps } from './index';
import { MENU_ROOMS } from '../components/shell/rooms';

/** A main-menu room that isn't built yet. It says so plainly; nothing here
 *  pretends (Jan 1: the rooms are named, their screens come one at a time). */
export default function RoomPage({ arg }: PageProps) {
  const room = MENU_ROOMS.find((r) => r.id === arg);
  return (
    <div className="oEmpty">
      <div className="ft">Coming soon</div>
      <p className="fsub">{room?.note ?? 'This room is on its way.'}</p>
    </div>
  );
}
