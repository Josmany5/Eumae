import type { Ref } from '../../../nav';
import { getTasks } from '../../../tasks';
import { getNotes, noteText, titleOf } from '../../../notes';
import { getGoals, goalCount } from '../../../goals';
import { getProjects, linkedIds, projectCountLabel } from '../../../projects';
import { getEvents } from '../../../events';
import { allSbx } from '../../../sandbox';
import { getFiles } from '../../../library';

/* The + menu's Library: the person's own things, read from the same stores the
 * Console rooms list (and the office's Context › Add from, Office.tsx). Picking
 * one attaches a Ref with `ctx`: the text Eumae reads with the next message
 * (src/request.ts ctxBlock), so an attached task or note really goes along. */

export const LIB_TABS = ['Tasks', 'Notes', 'Goals', 'Projects', 'Events', 'Studio', 'Docs'] as const;
export type LibTab = (typeof LIB_TABS)[number];

export interface LibRow {
  /** Unique within the menu's shared selection. */
  key: string;
  title: string;
  sub: string;
  tab: LibTab;
  ref: Ref;
}

const fmtD = (d?: string) =>
  d ? new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '';
const fmtMs = (ms?: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');

/** Chip icons are the composer's own (icons.tsx), so a chip looks like every
 *  other attachment. */
export function libRows(tab: LibTab): LibRow[] {
  switch (tab) {
    case 'Tasks':
      return getTasks()
        .filter((t) => !t.d)
        .map((t) => ({
          key: 'task:' + t.id,
          title: t.t,
          sub: t.due ? fmtD(t.due) + (t.tm ? ' · ' + t.tm : '') : 'No date',
          tab,
          ref: {
            label: t.t,
            icon: 'chk',
            ctx: `Task: ${t.t}${t.due ? ', due ' + fmtD(t.due) + (t.tm ? ' ' + t.tm : '') : ''}${t.sub?.length ? '\nSteps:\n' + t.sub.map((x) => (x.d ? '- [done] ' : '- ') + x.t).join('\n') : ''}`,
          },
        }));
    case 'Notes':
      return [...getNotes()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((n) => ({
          key: 'note:' + n.id,
          title: titleOf(n),
          sub: 'Edited ' + fmtMs(n.updatedAt),
          tab,
          ref: { label: titleOf(n), icon: 'doc', ctx: `Note: ${titleOf(n)}\n${noteText(n)}` },
        }));
    case 'Goals':
      return getGoals()
        .filter((g) => g.st !== 'let-go')
        .map((g) => ({
          key: 'goal:' + g.id,
          title: g.t,
          sub: goalCount(g) || (g.td ? 'By ' + fmtD(g.td) : 'Goal'),
          tab,
          ref: {
            label: g.t,
            icon: 'ctx',
            ctx: `Goal: ${g.t}${g.d ? '\n' + g.d : ''}${g.td ? '\nTarget date ' + fmtD(g.td) : ''}${g.tgt != null ? `\nProgress ${g.cur ?? 0} of ${g.tgt}${g.unit ? ' ' + g.unit : ''}` : ''}`,
          },
        }));
    case 'Projects': {
      const tasks = getTasks();
      return getProjects().map((p) => {
        const open = linkedIds(p.id, 'task')
          .map((id) => tasks.find((t) => t.id === id))
          .filter((t) => t && !t.d)
          .map((t) => '- ' + t!.t);
        return {
          key: 'project:' + p.id,
          title: p.n,
          sub: projectCountLabel(p),
          tab,
          ref: {
            label: p.n,
            icon: 'fol',
            ctx: `Project: ${p.n}${p.d ? '\n' + p.d : ''}${p.due ? '\nDue ' + fmtD(p.due) : ''}${open.length ? '\nOpen tasks:\n' + open.join('\n') : ''}`,
          },
        };
      });
    }
    case 'Events':
      return [...getEvents()]
        .sort((a, b) => (a.d + a.tm).localeCompare(b.d + b.tm))
        .map((e, i) => ({
          key: 'event:' + (e.id ?? i),
          title: e.t,
          sub: fmtD(e.d) + (e.tm ? ' · ' + e.tm : ''),
          tab,
          ref: {
            label: `${e.t} · ${fmtD(e.d)}`,
            icon: 'cal',
            ctx: `Event: ${e.t}, ${fmtD(e.d)}${e.tm ? ' ' + e.tm : ''}${e.loc ? ', at ' + e.loc : ''}`,
          },
        }));
    case 'Studio':
      /* What Eumae made in chat (the Sandbox): pages, widgets, games. */
      return allSbx().map((s) => {
        const v = s.versions[s.cur] ?? s.versions[s.versions.length - 1];
        const n = s.versions.length;
        return {
          key: 'studio:' + s.id,
          title: s.title,
          sub: `${n} version${n === 1 ? '' : 's'} · ${fmtMs(v?.at ?? s.createdAt)}`,
          tab,
          ref: { label: s.title, icon: 'tab-studio', ctx: `Studio item (made in Eumae): ${s.title}\n${v?.html ?? ''}` },
        };
      });
    case 'Docs':
      /* Library files (docs, PDFs, links, routines…). */
      return getFiles()
        .filter((f) => f.st === 'live')
        .map((f) => ({
          key: 'doc:' + f.id,
          title: f.t,
          sub: `${f.k.charAt(0) + f.k.slice(1).toLowerCase()} · ${fmtMs(f.createdAt)}`,
          tab,
          ref: { label: f.t, icon: 'doc', ctx: `Library file: ${f.t}\n${f.b}` },
        }));
  }
}

/** Which mock icon a Library row wears (the mock's per-tab glyphs). */
export const TAB_ICON: Record<LibTab, string> = {
  Tasks: 'Tasks',
  Notes: 'Notes',
  Goals: 'Goals',
  Projects: 'Projects',
  Events: 'Events',
  Studio: 'Studio',
  Docs: 'Docs',
};
