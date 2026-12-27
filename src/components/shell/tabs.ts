/** Where the shell is standing. Chat is home base; 'console' is the room
 *  behind the rail (its sheets and the pages opened from the menu). Kept as a
 *  two-value type because boot.ts validates saved places against it and the
 *  office picks its tabs by it. The old tab bar that drew these is gone. */
export type TabId = 'chat' | 'console';
