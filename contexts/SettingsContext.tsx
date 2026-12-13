import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, type UserSettings } from '@/services/api';
import { DEFAULT_SETTINGS } from '@/services/localDb';

/**
 * App-wide settings. There's no login: settings live on the device next to
 * the rest of the data.
 */
interface SettingsContextType {
  settings: UserSettings;
  isLoading: boolean;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  deleteAllData: () => Promise<void>;
  reload: () => Promise<void>;
}

export const SettingsContext = createContext<SettingsContextType | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [isLoading, setIsLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setSettings(await api.settings.get());
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const updateSettings = useCallback(async (patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    setSettings(await api.settings.update(patch));
  }, []);

  const deleteAllData = useCallback(async () => {
    await api.settings.deleteAll();
    setSettings({ ...DEFAULT_SETTINGS });
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, isLoading, updateSettings, deleteAllData, reload }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
