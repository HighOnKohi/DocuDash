import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { MOTION_DURATION } from '@/components/MotionPrimitives';
import { useTheme } from '@/contexts/ThemeContext';

export const unstable_settings = {
  anchor: '(tabs)',
};

/**
 * Resident stack navigator wrapping the bottom tab bar (`(tabs)`) and pushed
 * detail screens (`request/[id]`). Keeping `request/[id]` on the Stack instead
 * of as a hidden tab avoids Expo Router SDK 58's automatic redirect for hidden
 * tab routes (`href: null`) and provides proper back-stack navigation.
 */
export default function ResidentStackLayout() {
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
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="request/[id]" />
    </Stack>
  );
}
