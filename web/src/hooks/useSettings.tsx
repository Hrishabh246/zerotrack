import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { fetchSettings, patchSettings, type Settings } from '../lib/api';
import { setCurrencySymbol } from '../lib/currency';

type Ctx = {
  settings: Settings | null;
  ready: boolean;
  error: string | null;
  setTheme: (t: 'dark' | 'light') => void;
  reload: () => void;
};

const SettingsCtx = createContext<Ctx>(null as unknown as Ctx);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    fetchSettings()
      .then((s) => {
        setSettings(s);
        setCurrencySymbol(s.currency_symbol); // global: every money() call uses this
        document.documentElement.dataset.theme = s.theme;
        document.title = s.app_name || 'ZeroTrack';
        setReady(true);
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : String(e));
        setReady(true);
      });
  };

  useEffect(load, []);

  const setTheme = (t: 'dark' | 'light') => {
    document.documentElement.dataset.theme = t;
    if (settings) setSettings({ ...settings, theme: t });
    patchSettings({ theme: t }).catch(() => {});
  };

  return (
    <SettingsCtx.Provider value={{ settings, ready, error, setTheme, reload: load }}>
      {children}
    </SettingsCtx.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsCtx);
}
