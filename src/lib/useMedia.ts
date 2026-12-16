import { useTouchUi } from '../design/react/index.ts';

/** true, wenn die Touch-Hülle aktiv ist: Handy, Tablet und iPad (auch quer) – gleiche Grenze wie im CSS */
export function useIsMobile(): boolean {
  return useTouchUi();
}
