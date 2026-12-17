import { useEffect } from 'react';
import { refillLabel, refreshUsage, useUsage, useUsageWarn } from '../../usage';

/* The slim meter under the chat box: "42% used · Refills Jan 1".
 *
 *  One muted line under the composer at all times (Josmany's call, 2026-12-16:
 *  Settings plus this). Percentage only — no dollar figure exists anywhere in
 *  the browser to show. When the person has set their own warning line and the
 *  meter has crossed it, the line colours and says so plainly; when the month
 *  is used up it reads as a fact, not an error. The friendly card with the two
 *  doors lives in the chat itself (ChatScreen.tsx), where the person tried to
 *  send something.
 *
 *  Nothing renders until the first read answers: an unread meter says nothing
 *  rather than guess a percentage. */
export default function UsageLine() {
  const usage = useUsage();
  const warnAt = useUsageWarn();

  /* One read on mount; the screen re-reads after every reply it gets. */
  useEffect(() => {
    void refreshUsage();
  }, []);

  if (!usage) return null;
  const pct = usage.usedPct;
  const out = pct >= 100;
  const over = warnAt > 0 && pct >= warnAt;
  const refill = refillLabel(usage.refillsAt);
  return (
    <div className={`usageLine${out ? ' out' : over ? ' warn' : ''}`} role="status">
      {out
        ? `You’ve used all of this month’s AI usage${refill ? ` · Refills ${refill}` : ''}`
        : `${pct}% used${refill ? ` · Refills ${refill}` : ''}${over ? ` · past your ${warnAt}% warning` : ''}`}
    </div>
  );
}
