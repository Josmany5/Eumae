import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { verifyCaller } from './_caller.js';

/* Erase — POST /api/erase (his rule, Jan 1: "if a user deletes a chat it should
 * be gone, and a deleted memory gone with no backups").
 *
 * Deleting used to leave copies: a forgotten memory was only marked retired, a
 * deleted chat kept its whole text in its row (for Undo across devices), the
 * item_history trigger kept a full copy of every version of it, and turn_log
 * kept the messages of each turn. This wipes all of that for the caller, and
 * only the caller, once a delete is past its Undo:
 *
 *   - memories marked retired are deleted outright
 *   - a chat deleted more than GRACE ago keeps only an empty marker, so the
 *     caller's other devices learn it is gone and drop it too (a row removed
 *     outright would be uploaded again by a device that still had it); its
 *     text is gone
 *   - every history copy of those chats is deleted
 *   - every turn log of those chats, and of chats that no longer exist, is
 *     deleted
 *
 * It takes no input: it can only ever erase what the caller already deleted.
 * The service key is needed because history and turn logs are not writable
 * by the browser at all (supabase/001_core.sql, 004_turn_log.sql). The app
 * calls it a little after each delete and once when it opens; running it
 * twice changes nothing. */

const GRACE_MS = 15_000;

function service() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Storage is not configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let callerId: string | null;
  try {
    callerId = await verifyCaller(req);
  } catch {
    return res.status(500).json({ error: 'Sign-in service is not configured' });
  }
  if (!callerId) return res.status(401).json({ error: 'Sign in required' });
  res.setHeader('Cache-Control', 'no-store');

  try {
    const db = service();
    const cutoff = new Date(Date.now() - GRACE_MS).toISOString();

    const mem = await db.from('memories').delete().eq('user_id', callerId).not('retired_at', 'is', null);
    if (mem.error) throw new Error(`memories: ${mem.error.message}`);

    const gone = await db
      .from('items')
      .select('id')
      .eq('user_id', callerId)
      .eq('kind', 'thread')
      .not('deleted_at', 'is', null)
      .lt('deleted_at', cutoff);
    if (gone.error) throw new Error(`threads: ${gone.error.message}`);
    const ids = (gone.data ?? []).map((r) => String((r as { id: unknown }).id));

    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200);
      /* Empty the marker first (the history trigger copies this change too),
         then delete every history copy, the one just made included. */
      const blank = await db
        .from('items')
        .update({ data: {} })
        .eq('user_id', callerId)
        .eq('kind', 'thread')
        .in('id', part);
      if (blank.error) throw new Error(`blank: ${blank.error.message}`);
      const hist = await db.from('item_history').delete().eq('user_id', callerId).eq('kind', 'thread').in('id', part);
      if (hist.error) throw new Error(`history: ${hist.error.message}`);
      const logs = await db.from('turn_log').delete().eq('user_id', callerId).in('thread_id', part);
      if (logs.error) throw new Error(`turn logs: ${logs.error.message}`);
    }

    /* Turn logs of chats that no longer exist at all. */
    const live = await db.from('items').select('id').eq('user_id', callerId).eq('kind', 'thread').is('deleted_at', null);
    if (live.error) throw new Error(`live threads: ${live.error.message}`);
    const keep = new Set((live.data ?? []).map((r) => String((r as { id: unknown }).id)));
    const logged = await db.from('turn_log').select('thread_id').eq('user_id', callerId).not('thread_id', 'is', null);
    if (logged.error) throw new Error(`turn log ids: ${logged.error.message}`);
    const orphans = [...new Set((logged.data ?? []).map((r) => String((r as { thread_id: unknown }).thread_id)))].filter(
      (id) => !keep.has(id),
    );
    for (let i = 0; i < orphans.length; i += 200) {
      const del = await db.from('turn_log').delete().eq('user_id', callerId).in('thread_id', orphans.slice(i, i + 200));
      if (del.error) throw new Error(`orphan logs: ${del.error.message}`);
    }

    return res.status(200).json({ ok: true, chats: ids.length });
  } catch (e) {
    console.error('Erase failed:', e instanceof Error ? e.message : e);
    return res.status(503).json({ error: 'Could not finish erasing. It will try again.' });
  }
}
