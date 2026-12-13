import { useContext } from 'react';
import { useColorScheme } from 'react-native';
import colors from '@/constants/colors';
import { SettingsContext } from '@/contexts/SettingsContext';

/**
 * Design tokens for the active theme. Honors the Light/Dark/System choice in
 * Settings, falling back to the device appearance.
 */
export function useColors() {
  const system = useColorScheme();
  const theme = useContext(SettingsContext)?.settings.theme ?? 'system';
  const scheme = theme === 'light' || theme === 'dark' ? theme : system;
  const palette = scheme === 'dark' ? colors.dark : colors.light;
  return { ...palette, radius: colors.radius };
}
