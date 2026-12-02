import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { MOTION_DURATION } from '@/components/MotionPrimitives';
import { useTheme } from '@/contexts/ThemeContext';

export default function AuthLayout() {
  const { colors, glassEffectsEnabled } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'fade_from_bottom',
        animationDuration: MOTION_DURATION.normal,
        contentStyle: {
          backgroundColor:
            Platform.OS !== 'web' && glassEffectsEnabled ? 'transparent' : colors.surfaceMuted,
        },
      }}
    />
  );
}
