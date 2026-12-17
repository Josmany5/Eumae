import type { VercelRequest } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/* The caller check, in one place for every endpoint that needs it.
 *
 *  It used to live inside api/ai.ts. It moved when /api/usage arrived
 *  (2026-12-16): the meter endpoint answers only signed-in people too, and two
 *  copies of "who is this?" is two places to forget the no-guests rule in.
 *
 *  A Supabase token is the only credential this server takes, and since
 *  2026-12-16 (no guests; Josmany's call) it has to belong to a real person: an
 *  anonymous user — `is_anonymous`, or any user with no email, which is the
 *  same thing in this project's sign-ins — is refused with the same 401 as no
 *  token at all, before any provider key is touched. The browser refuses a
 *  guest session too (src/auth.ts), but this is the half that does not depend
 *  on which build the browser is running.
 *
 *  checks/door.mjs reads this file for the guest verdict, so the check still
 *  holds wherever the function lives. */
export async function verifyCaller(req: VercelRequest): Promise<string | null> {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('Supabase is not configured');
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const supabase = createClient(url, anonKey);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  const user = data.user as { id: string; email?: string | null; is_anonymous?: boolean };
  if (user.is_anonymous === true || !user.email) return null;
  return user.id;
}
