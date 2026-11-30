import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { useTheme } from '@/contexts/ThemeContext';

/**
 * Safety-net route for stray `docudash:///turnstile-callback` redirects so
 * Expo Router never displays an Unmatched Route screen on mobile devices.
 */
export default function TurnstileCallbackScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  useEffect(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(auth)');
    }
  }, []);

  return (
    <View
      className="flex-1 items-center justify-center bg-surface px-6"
      style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
    >
      <View className="w-full max-w-sm items-center gap-4">
        <Image
          source={logoSource}
          resizeMode="contain"
          style={{ width: 56, height: 56, borderRadius: 14 }}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text className="text-base font-bold text-ink">Returning to DocuDash...</Text>
        <Text className="text-center text-sm text-ink-muted">
          Finishing human verification.
        </Text>
      </View>
    </View>
  );
}
