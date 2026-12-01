import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { useTheme } from '@/contexts/ThemeContext';

export default function AuthLayout() {
  const { colors, glassEffectsEnabled } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor:
            Platform.OS !== 'web' && glassEffectsEnabled ? 'transparent' : colors.surfaceMuted,
        },
      }}
    />
  );
}
