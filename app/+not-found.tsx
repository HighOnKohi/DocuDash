import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { useTheme } from '@/contexts/ThemeContext';

/**
 * Clean DocuDash fallback route replacing Expo Router's default dark Unmatched
 * Route screen so unexpected deep links never expose raw callback parameters.
 */
export default function NotFoundScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  return (
    <View
      className="flex-1 items-center justify-center bg-surface px-6"
      style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
    >
      <View className="w-full max-w-md items-center gap-5">
        <Image
          source={logoSource}
          resizeMode="contain"
          style={{ width: 64, height: 64, borderRadius: 16 }}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />

        <View className="items-center gap-2">
          <View className="h-12 w-12 items-center justify-center rounded-full bg-primary-50">
            <MaterialIcons name="explore-off" size={26} color={colors.primary} />
          </View>
          <Text className="text-center text-2xl font-extrabold text-ink">Page not found</Text>
          <Text className="text-center text-sm leading-5 text-ink-muted">
            The screen or link you opened is not available. Return to DocuDash to continue.
          </Text>
        </View>

        <Pressable
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/');
            }
          }}
          accessibilityRole="button"
          accessibilityLabel="Return to DocuDash"
          className="min-h-[52px] w-full flex-row items-center justify-center rounded-full bg-primary px-6"
          style={({ pressed }) => (pressed ? { opacity: 0.9 } : undefined)}
        >
          <Text className="text-base font-bold text-white">Return to DocuDash</Text>
        </Pressable>
      </View>
    </View>
  );
}
