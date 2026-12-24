import { dataClient } from './auth';

/* Eumae's log, from the browser's side (2026-12-24).
 *
 *  The server writes one row per chat turn for the accounts on its log list
 *  (api/_turnlog.ts, supabase/004_turn_log.sql). Row-level security lets a
 *  signed-in person read only their own rows, so this simply asks for the
 *  newest fifty: an account that is not logged gets none, and Settings → Logs
 *  then shows nothing extra at all.
 *
 *  turnReport() turns a row into plain text made for pasting into a chat with
 *  whoever is fixing Eumae — every round, every tool call, every refusal and
 *  the exact error, in that order. */

export interface LoggedCall {
  tool: string;
  args: string;
  result: 'ok' | 'refused' | 'threw';
  said: string;
  ms: number;
}

export interface LoggedRound {
  text: string;
  finish: string;
  ms: number;
  calls: LoggedCall[];
  card?: string[];
}

export interface TurnRow {
  id: string;
  at: string;
  thread_id: string | null;
  model: string | null;
  message: string | null;
  outcome: string | null;
  seconds: number | string | null;
  rounds: number | null;
  steps: LoggedRound[] | null;
  error: string | null;
  search_used: boolean | null;
}

/** The newest 50 of this person's own turns; [] when there are none, the
 *  table is not there yet, or the read fails — the section then stays hidden. */
export async function loadTurnLog(): Promise<TurnRow[]> {
  try {
    const db = await dataClient();
    if (!db) return [];
    const { data, error } = await db.from('turn_log').select('*').order('at', { ascending: false }).limit(50);
    if (error || !Array.isArray(data)) return [];
    return data as TurnRow[];
  } catch {
    return [];
  }
}

/** When, on this person's own clock. */
export function turnTime(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? at : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

/** One turn as plain text, for pasting into a chat. */
export function turnReport(r: TurnRow): string {
  const out: string[] = [];
  out.push(`Turn ${turnTime(r.at)} · ${r.model ?? '?'} · ${r.outcome ?? '?'} · ${r.seconds ?? '?'} s · ${r.rounds ?? 0} round(s)${r.search_used ? ' · searched the web' : ''}`);
  out.push(`Message: ${r.message ?? ''}`);
  (r.steps ?? []).forEach((st, i) => {
    out.push(`Round ${i + 1} (${st.ms} ms${st.finish ? `, finish ${st.finish}` : ''})`);
    if (st.text) out.push(`  Said: ${st.text.replace(/\s+/g, ' ')}`);
    for (const c of st.calls ?? []) {
      out.push(`  ${c.result === 'ok' ? 'OK' : c.result.toUpperCase()} ${c.tool} (${c.ms} ms)`);
      out.push(`    args: ${c.args}`);
      out.push(`    ${c.result === 'ok' ? 'answer' : 'told the model'}: ${c.said}`);
    }
    if (st.card?.length) {
      out.push('  Card:');
      for (const l of st.card) out.push(`    ${l}`);
    }
  });
  if (r.error) out.push(`Error: ${r.error}`);
  return out.join('\n');
}

/** Put text on the clipboard; false when the browser would not. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Fall through to the old way. */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
