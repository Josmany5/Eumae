import type { ComponentType } from 'react';
import type { TabId } from '../components/shell/TabBar';
import ChatScreen from './ChatScreen';
import ConsoleScreen from './ConsoleScreen';

// One screen per tab. The shell never changes when a screen does — this
// map is the only place a tab knows what it renders.
export const SCREENS: Record<TabId, ComponentType> = {
  chat: ChatScreen,
  console: ConsoleScreen,
};

export const LABELS: Record<TabId, string> = {
  chat: 'Chat',
  console: 'Console',
};
