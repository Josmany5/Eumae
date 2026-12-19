import { signOutSession } from './auth';
import { clearUploads } from './uploads';
import { wipeKeys } from './wipe';
import { flushNow, stopSync, unsyncedCounts } from './sync';

/* Leaving, in order: save first, then wipe the device back to default, then
 * end the session. If the save cannot finish, nothing is wiped and the person
 * is asked in numbers — "2 changes and 3 photos will be lost" — before
 * anything irreversible happens. Uploads never sync, so photos are always on
 * that list; they live only on this device.
 *
 * The wipe itself is three ordered steps, and the order is the safety: the
 * upload database (the one step that can fail) goes first, so a failure there
 * leaves the device untouched and the person still signed in; then the sync
 * engine is stopped, so a save still in flight cannot write onto a device
 * that is about to be wiped; then the keys go — synchronous, cannot fail. */

export type SignOutResult =
  | { done: true }
  | { done: false; reason: 'unsaved'; changes: number; photos: number }
  | { done: false; reason: 'photos'; changes: number; photos: number }
  | { done: false; reason: 'clear-failed' };

/** "2 changes and 3 photos" — the part of the warning that says what. */
export function lossLine(changes: number, photos: number): string {
  const bits: string[] = [];
  if (changes > 0) bits.push(`${changes} ${changes === 1 ? 'change' : 'changes'}`);
  if (photos > 0) bits.push(`${photos} ${photos === 1 ? 'photo' : 'photos'}`);
  return bits.join(' and ');
}

/** The whole sentence under the warning's title. `unsaved` is a save that
 *  could not finish; `photos` is a save that finished and only the uploads
 *  are at stake. */
export function lossBody(reason: 'unsaved' | 'photos', changes: number, photos: number): string {
  const line = lossLine(changes, photos);
  if (reason === 'photos') return `${line} will be lost. Uploaded files live only on this device.`;
  if (photos > 0) return `${line} will be lost. The changes could not be saved, and photos live only on this device.`;
  return `${line} will be lost. The changes never reached the server.`;
}

/** The wipe, once the decision to leave is made. Returns false when the
 *  upload database could not be deleted — nothing else has moved then. */
async function wipeDevice(): Promise<boolean> {
  try {
    await clearUploads();
  } catch {
    return false;
  }
  stopSync();
  wipeKeys();
  return true;
}

/** Sign out of this device.
 *
 *  First the pending save, and the count is taken after it: whatever still
 *  differs from the account is exactly what the warning names, so a save that
 *  went through produces no warning at all. With nothing at stake the device
 *  is wiped and the session ended. Otherwise the result says why, with
 *  numbers, and nothing has moved yet — `anyway: true` is the person's answer
 *  to that box, and it wipes without trying again (they were already told the
 *  save failed). */
export async function signOutUser(opts?: { anyway?: boolean }): Promise<SignOutResult> {
  if (!opts?.anyway) {
    await flushNow();
    const counts = unsyncedCounts();
    if (counts.changes > 0) return { done: false, reason: 'unsaved', ...counts };
    if (counts.photos > 0) return { done: false, reason: 'photos', ...counts };
  }
  if (!(await wipeDevice())) return { done: false, reason: 'clear-failed' };
  await signOutSession();
  return { done: true };
}

/** Delete everything: wipe this device and end the session, with no save and
 *  no warning — the person pressed the word for it. False means the wipe
 *  failed and nothing was signed out. */
export async function eraseDevice(): Promise<boolean> {
  if (!(await wipeDevice())) return false;
  await signOutSession();
  return true;
}
