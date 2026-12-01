import { createContext, useContext } from 'react';
import type { GameData } from '../data/loader';
import type { ModeKey } from '../store/db';
import type { Settings } from '../store/settings';
import type { QuestionMode } from '../engine/types';

export type Screen =
  | { name: 'home' }
  | { name: 'land'; resume?: boolean; replaySignature?: string }
  | { name: 'sea'; resume?: boolean }
  | { name: 'expedition'; resume?: boolean }
  | { name: 'linear'; routeId?: string; resume?: boolean }
  | { name: 'quiz'; mode: QuestionMode | 'review'; resume?: boolean }
  | { name: 'review' }
  | { name: 'progress' }
  | { name: 'settings' }
  | { name: 'about' };

export interface AppCtx {
  data: GameData;
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  go: (s: Screen) => void;
  theme: string;
}

export const Ctx = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('contexto ausente');
  return c;
}

export const MODE_LABEL: Record<ModeKey, string> = {
  land: 'Travessia terrestre',
  sea: 'Travessia marítima',
  linear: 'Rota costeira',
  physical_geography: 'Geografia física',
  geopolitics: 'Geopolítica',
  history: 'História contemporânea',
  expedition: 'Expedição integrada',
};
