import AsyncStorage from '@react-native-async-storage/async-storage';
import { colorScheme as nwColorScheme, vars } from 'nativewind';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform, useColorScheme as useSystemColorScheme } from 'react-native';

import {
  getThemeColors,
  getThemeCssVariables,
  type ResolvedColorScheme,
  type ThemeColors,
  type ThemePreference,
} from '@/constants/theme';

const THEME_STORAGE_KEY = 'docudash.theme_preference';
const GLASS_EFFECTS_STORAGE_KEY = 'docudash.glass_effects_enabled';

export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedScheme: ResolvedColorScheme;
  isDark: boolean;
  colors: ThemeColors;
  themeVars: ReturnType<typeof vars>;
  glassEffectsEnabled: boolean;
  setPreference: (next: ThemePreference) => void;
  toggleTheme: () => void;
  setGlassEffectsEnabled: (enabled: boolean) => void;
  toggleGlassEffects: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

function readWebPreference(): ThemePreference | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : null;
  } catch {
    return null;
  }
}

function readWebGlassPreference(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
    return false;
  }
  try {
    return window.localStorage.getItem(GLASS_EFFECTS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

async function persistPreference(preference: ThemePreference): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, preference);
      } catch {
        // Ignore storage quota / privacy mode failures.
      }
    }
    return;
  }

  try {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Ignore persistence failures on native.
  }
}

async function persistGlassPreference(enabled: boolean): Promise<void> {
  const serialized = enabled ? 'true' : 'false';
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(GLASS_EFFECTS_STORAGE_KEY, serialized);
      } catch {
        // Ignore storage quota / privacy mode failures.
      }
    }
    return;
  }

  try {
    await AsyncStorage.setItem(GLASS_EFFECTS_STORAGE_KEY, serialized);
  } catch {
    // Ignore persistence failures on native.
  }
}

export function useTheme(): ThemeContextValue {
  const value = use(ThemeContext);
  if (!value) {
    throw new Error('useTheme must be used inside <AppThemeProvider>.');
  }
  return value;
}

export function AppThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useSystemColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(
    () => readWebPreference() ?? 'light'
  );
  // Glass effects are disabled by default for crisp readability & performance; users can opt in via Settings.
  const [glassEffectsEnabled, setGlassEffectsEnabledState] = useState<boolean>(() =>
    readWebGlassPreference()
  );

  // Hydrate persisted preferences on native after mount.
  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    let isActive = true;
    void (async () => {
      try {
        const [storedTheme, storedGlass] = await Promise.all([
          AsyncStorage.getItem(THEME_STORAGE_KEY),
          AsyncStorage.getItem(GLASS_EFFECTS_STORAGE_KEY),
        ]);
        if (!isActive) return;
        if (isThemePreference(storedTheme)) {
          setPreferenceState(storedTheme);
        }
        if (storedGlass === 'true' || storedGlass === 'false') {
          setGlassEffectsEnabledState(storedGlass === 'true');
        }
      } catch {
        // Keep default light / glass-disabled preferences on storage read error.
      }
    })();

    return () => {
      isActive = false;
    };
  }, []);

  const resolvedScheme: ResolvedColorScheme =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  // Keep NativeWind's `dark:` utilities and web document root class in sync.
  useEffect(() => {
    try {
      nwColorScheme.set(preference);
    } catch {
      // Ignore if NativeWind darkMode flag hasn't mounted yet.
    }

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const root = document.documentElement;
      root.classList.toggle('dark', resolvedScheme === 'dark');
      root.style.colorScheme = resolvedScheme;
    }
  }, [preference, resolvedScheme]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void persistPreference(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setPreference(resolvedScheme === 'dark' ? 'light' : 'dark');
  }, [resolvedScheme, setPreference]);

  const setGlassEffectsEnabled = useCallback((enabled: boolean) => {
    setGlassEffectsEnabledState(enabled);
    void persistGlassPreference(enabled);
  }, []);

  const toggleGlassEffects = useCallback(() => {
    setGlassEffectsEnabled(!glassEffectsEnabled);
  }, [glassEffectsEnabled, setGlassEffectsEnabled]);

  const colors = useMemo(() => getThemeColors(resolvedScheme), [resolvedScheme]);
  const themeVars = useMemo(() => vars(getThemeCssVariables(resolvedScheme)), [resolvedScheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedScheme,
      isDark: resolvedScheme === 'dark',
      colors,
      themeVars,
      glassEffectsEnabled,
      setPreference,
      toggleTheme,
      setGlassEffectsEnabled,
      toggleGlassEffects,
    }),
    [
      preference,
      resolvedScheme,
      colors,
      themeVars,
      glassEffectsEnabled,
      setPreference,
      toggleTheme,
      setGlassEffectsEnabled,
      toggleGlassEffects,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
