import { resetStores } from './storage';

/* Leaving the device: what "back to default" means on this side of the wire.
 *
 * Everything Eumae keeps in the browser sits under the `eumae:` prefix —
 * the stores, the sync base, the memories, the preferences and the upload
 * index — so one prefix rule is the whole list, and the uploads' own
 * IndexedDB database is the only thing a prefix cannot reach. checks/
 * server.mjs gates both rules over the source.
 *
 * The wipe is two steps with two different natures and src/signout.ts runs
 * them in order: the upload database first (`clearUploads` in uploads.ts —
 * the one step that can fail), then this one, `wipeKeys`, which cannot. The
 * Supabase session is deliberately not touched here: it is the library's own
 * key, and ending it is src/auth.ts's job, after the device is clean. Storage
 * that is not ours is never read or removed. */

export const DEVICE_PREFIX = 'eumae:';

function keysUnder(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(DEVICE_PREFIX)) keys.push(k);
  }
  return keys;
}

/** Every browser key this device holds for Eumae, localStorage and the
 *  per-tab sessionStorage marker src/boot.ts keeps. */
export function deviceKeys(): string[] {
  return [...keysUnder(localStorage), ...keysUnder(sessionStorage)];
}

/** Remove every Eumae key from this device and drop the store caches: the
 *  next read comes from what is stored now — nothing, so the seed and the
 *  default look. Synchronous and cannot fail; the upload database has to be
 *  gone before this runs, which is why it is not inside it. */
export function wipeKeys(): void {
  for (const k of keysUnder(localStorage)) localStorage.removeItem(k);
  for (const k of keysUnder(sessionStorage)) sessionStorage.removeItem(k);
  resetStores();
}
