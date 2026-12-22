import type { VercelRequest, VercelResponse } from '@vercel/node';

/* CORS for the endpoints the app's own origin calls (S7: /api/act shares it
 * with /api/ai). A browser only sends a preflight, and only reveals the answer,
 * when the page sits on another origin — the app itself is served by the same
 * project as these functions, so its own calls are same-origin and need none of
 * this. What is left is the dev case: `npm run dev` on Vite's port talking to a
 * deployed API. So an origin is answered when it is this very host, or when it
 * is localhost. */

/** Whether a cross-origin caller is one these endpoints answer. */
export function isOurOwnOrigin(origin: string, host: string | undefined): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (host && url.host === host) return true;
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
}

export function applyCors(req: VercelRequest, res: VercelResponse): void {
  const origin = req.headers.origin;
  const host = Array.isArray(req.headers.host) ? req.headers.host[0] : req.headers.host;
  // The answer depends on who asked, so anything caching it must know that.
  res.setHeader('Vary', 'Origin');
  if (typeof origin !== 'string' || !isOurOwnOrigin(origin, host)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
}
