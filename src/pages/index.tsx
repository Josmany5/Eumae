import type { ComponentType } from 'react';
import SearchPage from './SearchPage';
import NotesPage from './NotesPage';
import NoteViewPage from './NoteViewPage';
import TasksPage from './TasksPage';
import CalendarPage from './CalendarPage';
import EventsPage from './EventsPage';
import GoalsPage from './GoalsPage';
import ProjectsPage from './ProjectsPage';
import ProjectPage from './ProjectPage';
import BriefPage from './BriefPage';
import FlowsPage from './FlowsPage';
import ViewPage from './ViewPage';
import EditPage from './EditPage';
import VersionPage from './VersionPage';
import RolePage from './RolePage';
import RoomPage from './RoomPage';

export interface PageProps {
  /** Whatever the caller passed to nav.go(name, arg). */
  arg?: unknown;
}

export interface PageDef {
  title: string;
  /** A title that depends on what was opened (the item's own name). */
  titleOf?: (arg: unknown) => string;
  page: ComponentType<PageProps>;
}

/**
 * Every sub-page, in one place — the mockup's `PGF` map.
 * `goPage('tasks')` in the mockup becomes `nav.go('tasks')` here.
 * A new page is one row.
 */
export const PAGES: Record<string, PageDef> = {
  search: { title: 'Search', page: SearchPage },
  notes: { title: 'Notes', page: NotesPage },
  note: { title: '', page: NoteViewPage },
  tasks: { title: 'Tasks', page: TasksPage },
  cal: { title: 'Calendar', page: CalendarPage },
  events: { title: 'Events', page: EventsPage },
  goals: { title: 'Goals', page: GoalsPage },
  projects: { title: 'Projects', page: ProjectsPage },
  project: { title: 'Project', page: ProjectPage },
  brief: { title: "Today's briefing", page: BriefPage },
  flows: { title: 'Flows', page: FlowsPage },
  /* Old links: a flow opens in Eumae's office now (no separate page or form). */
  flow: { title: 'Flows', page: FlowsPage },
  flowedit: { title: 'Flows', page: FlowsPage },
  view: { title: '', page: ViewPage },
  edit: { title: 'Edit', page: EditPage },
  ver: { title: '', page: VersionPage },
  role: { title: 'Create a role', page: RolePage },
  /* A main-menu room (arg = its id), plain until it is built. */
  room: {
    title: 'Room',
    titleOf: (arg) => {
      const labels: Record<string, string> = { people: 'People', courses: 'Courses', studio: 'Studio', automations: 'Automations', library: 'Library', extensions: 'Extensions' };
      return labels[String(arg)] ?? '';
    },
    page: RoomPage,
  },
};

export function pageTitle(name: string, arg?: unknown): string {
  const d = PAGES[name];
  if (d?.titleOf) return d.titleOf(arg) || d.title;
  return d?.title ?? name;
}