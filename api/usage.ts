import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyCaller } from './_caller.js';
import { meter } from './_usage.js';

/* The meter — GET /api/usage, the only door the browser has to its own usage.
 *
 *  It answers `{ usedPct, refillsAt }` and nothing else: how much of this
 *  month's AI allowance is used, as a whole percentage, and when it starts
 *  over. No dollar figure, no allowance, no per-call rows, no token counts —
 *  by Josmany's rule the app never shows money, and the table behind this is
 *  not readable by the public key at all (supabase/002_usage.sql), so the rule
 *  holds against a curious console too. src/usage.ts draws what comes back.
 *
 *  Signed-in people only, through the same check as /api/ai: a guest or no
 *  token is the same 401. When the storage cannot be read (the SQL not run, the
 *  service key missing) the answer is 503 and the app shows "can't be read right
 *  now" — it never guesses a number. A 0% that means "unknown" would be a
 *  meter that lies.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let callerId: string | null;
  try {
    callerId = await verifyCaller(req);
  } catch {
    return res.status(500).json({ error: 'Sign-in service is not configured' });
  }
  if (!callerId) {
    return res.status(401).json({ error: 'Sign in required' });
  }

  res.setHeader('Cache-Control', 'no-store');
  try {
    return res.status(200).json(await meter(callerId));
  } catch (e) {
    console.error('Usage meter failed:', e instanceof Error ? e.message : e);
    return res.status(503).json({ error: 'Usage can’t be read right now.' });
  }
}
