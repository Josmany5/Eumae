import type { ComponentType, ReactNode } from 'react';
import ConsoleScreen from '../../screens/ConsoleScreen';
import TasksPage from '../../pages/TasksPage';
import CalendarPage from '../../pages/CalendarPage';
import NotesPage from '../../pages/NotesPage';
import GoalsPage from '../../pages/GoalsPage';
import ProjectsPage from '../../pages/ProjectsPage';
import FlowsPage from '../../pages/FlowsPage';
import { Desk } from './Office';

/* The rail, in his order (Dec 26): Desk, then the Console rooms. Each opens as
   a bottom sheet holding the page that already exists for it; nothing here is
   redesigned. Flows are his routines and habits. The shortcut bar shows the
   same list for now. */
export type RoomKey = 'desk' | 'today' | 'tasks' | 'cal' | 'notes' | 'goals' | 'projects' | 'flows';

export interface Room {
  key: RoomKey;
  label: string;
  /** The sheet's title. */
  title: string;
  icon: ReactNode;
  /** 'screen' rooms bring their own padding (the Console dashboard); 'page'
   *  rooms sit in the same .pageBody they sat in as pushed pages. */
  kind: 'screen' | 'page';
  body: ComponentType;
}

/* Line icons from the swipe prototype, drawn at 24 with a 1.7 stroke. */
const I = (d: ReactNode) => (
  <svg className="shI" viewBox="0 0 24 24" aria-hidden="true">
    {d}
  </svg>
);

export const SH_ICONS = {
  menu: I(<path d="M4 7h16M4 12h16M4 17h10" />),
  tool: I(<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" />),
  pencil: I(<path d="M12 20h8M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />),
  search: I(<><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>),
  settings: I(<><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" /><circle cx="15" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="18" r="2" /></>),
  chat: I(<path d="M4 5h16v11H9l-5 4z" />),
  desk: I(<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8zM19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />),
  today: I(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>),
  tasks: I(<><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M8.5 12l2.5 2.5 5-5" /></>),
  cal: I(<><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>),
  events: I(<><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /><circle cx="12" cy="15" r="1.6" /></>),
  notes: I(<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h4" />),
  goals: I(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" /></>),
  projects: I(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />),
  /* A loop: routines and habits come back around. */
  flows: I(<><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7" /><path d="M20 4v4.7h-4.7" /><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3" /><path d="M4 20v-4.7h4.7" /></>),
  office: I(<><path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z" /><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" /></>),
  people: I(<><circle cx="9" cy="8" r="3.2" /><path d="M3 20a6 6 0 0 1 12 0" /><circle cx="17" cy="9" r="2.4" /><path d="M15.5 14.2A5 5 0 0 1 21 19" /></>),
  courses: I(<><path d="M2.5 9L12 4.5 21.5 9 12 13.5z" /><path d="M6.5 11v4.5c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3V11" /></>),
  studio: I(<><path d="M4 20l4-1 10.5-10.5a2.1 2.1 0 0 0-3-3L5 16z" /><path d="M14 7l3 3" /></>),
  automations: I(<><rect x="5" y="8" width="14" height="11" rx="3" /><path d="M12 4v4M9.5 13h.01M14.5 13h.01M2.5 13h2.5M19 13h2.5" /></>),
  library: I(<><path d="M4 4h4v16H4zM10 4h4v16h-4z" /><path d="M16 5.2l3.8-1 3 15.6-3.8 1z" /></>),
  extensions: I(<><path d="M9 4h2a2 2 0 1 1 4 0h2a1 1 0 0 1 1 1v3a2 2 0 1 1 0 4v3a1 1 0 0 1-1 1h-3a2 2 0 1 0-4 0H7a1 1 0 0 1-1-1v-3a2 2 0 1 0 0-4V5a1 1 0 0 1 1-1z" /></>),
  x: I(<path d="M6 6l12 12M18 6L6 18" />),
  back: I(<path d="M15 6l-6 6 6 6" />),
};

export const ROOMS: Room[] = [
  { key: 'desk', label: 'Desk', title: "Eumae's Desk", icon: SH_ICONS.desk, kind: 'page', body: Desk },
  { key: 'today', label: 'Today', title: 'Today', icon: SH_ICONS.today, kind: 'screen', body: ConsoleScreen },
  { key: 'tasks', label: 'Tasks', title: 'Tasks', icon: SH_ICONS.tasks, kind: 'page', body: TasksPage },
  { key: 'cal', label: 'Calendar', title: 'Calendar', icon: SH_ICONS.cal, kind: 'page', body: CalendarPage },
  { key: 'notes', label: 'Notes', title: 'Notes', icon: SH_ICONS.notes, kind: 'page', body: NotesPage },
  { key: 'goals', label: 'Goals', title: 'Goals', icon: SH_ICONS.goals, kind: 'page', body: GoalsPage },
  { key: 'projects', label: 'Projects', title: 'Projects', icon: SH_ICONS.projects, kind: 'page', body: ProjectsPage },
  { key: 'flows', label: 'Flows', title: 'Flows', icon: SH_ICONS.flows, kind: 'page', body: FlowsPage },
];

export const roomOf = (key: RoomKey): Room => ROOMS.find((r) => r.key === key) ?? ROOMS[0];

/** The main menu's rooms, in his order (locked Dec 30 to Jan 1): People,
 *  Courses, Studio, Automations, Library, Extensions. None is built yet (the
 *  old Studio, Classroom, Guild and Library screens were cut Dec 26), so each
 *  opens the plain 'room' page that says so. The Console rooms live on the rail. */
export const MENU_ROOMS: { id: string; label: string; icon: ReactNode; note: string }[] = [
  { id: 'people', label: 'People', icon: SH_ICONS.people, note: 'Your circles, messages, shared work and Teammates will live here.' },
  { id: 'courses', label: 'Courses', icon: SH_ICONS.courses, note: 'Courses, lessons and your progress will live here.' },
  { id: 'studio', label: 'Studio', icon: SH_ICONS.studio, note: 'Everything you make, and the editor, will live here.' },
  { id: 'automations', label: 'Automations', icon: SH_ICONS.automations, note: 'Your bots and AI jobs, their schedules and runs, will live here.' },
  { id: 'library', label: 'Library', icon: SH_ICONS.library, note: 'Your files, uploads and finished work will live here.' },
  { id: 'extensions', label: 'Extensions', icon: SH_ICONS.extensions, note: 'Apps, skills and actions Eumae can use will live here.' },
];
