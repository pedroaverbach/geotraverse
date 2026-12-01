import { useCallback, useEffect, useState } from 'react';
import { kvGet, kvSet, type Assistance, type ModeKey } from './db';
import type { Level } from '../engine/types';

export interface Settings {
  assistance: Assistance;
  projection: 'globe' | 'flat';
  region: string;
  levelOverride: Partial<Record<ModeKey, Level | null>>;
  theme: 'auto' | 'light' | 'dark';
  preferText: boolean;
  questionsPerRound: number;
}

export const DEFAULT_SETTINGS: Settings = {
  assistance: 'semi',
  projection: 'globe',
  region: 'region:mundo',
  levelOverride: {},
  theme: 'auto',
  preferText: false,
  questionsPerRound: 8,
};

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    kvGet<Partial<Settings>>('settings').then((s) => {
      setSettings({ ...DEFAULT_SETTINGS, ...(s ?? {}) });
      setLoaded(true);
    });
  }, []);
  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void kvSet('settings', next);
      return next;
    });
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);
  return { settings, update, loaded };
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
