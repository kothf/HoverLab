import { createContext, useContext } from 'react';
import type { UnitSystem } from '../lib/units';
import type { AiSettings } from '../ai/settings';

export const UnitsContext = createContext<UnitSystem>('metric');
export const useUnits = () => useContext(UnitsContext);

/** Assistant settings and the "ask about this build" entry point, for panels deep in the tree. */
export interface AiCtx {
  settings: AiSettings;
  onSettings: (s: AiSettings) => void;
  ask: (question: string) => void;
}
export const AiContext = createContext<AiCtx | null>(null);
export const useAi = () => useContext(AiContext);
