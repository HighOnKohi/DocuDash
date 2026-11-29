import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useState, type ComponentProps } from 'react';
import { Keyboard, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface } from '@/components/GlassSurface';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

/**
 * Recommended scroll bottom padding on screens rendered beneath the floating pill bar
 * so lower cards and action buttons always remain clear and reachable.
 */
export const FLOATING_NAV_CLEARANCE = 112;

export interface FloatingPillNavItem {
  key: string;
  label: string;
  icon: MaterialIconName;
  active: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
  onLongPress?: () => void;
}

export interface FloatingPillNavBarProps {
  items: FloatingPillNavItem[];
  maxWidth?: number;
}

/**
 * Floating frosted-glass pill navigation bar anchored above the bottom safe area.
 * Automatically hides while the native soft keyboard is open so form inputs stay unobstructed.
 */
export function FloatingPillNavBar({ items, maxWidth = 430 }: FloatingPillNavBarProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (keyboardVisible || items.length === 0) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: Math.max(insets.bottom, 12) + 8,
        zIndex: 50,
        alignItems: 'center',
      }}
    >
      <GlassSurface
        intensity="prominent"
        interactive
        borderRadius={9999}
        style={{
          width: '100%',
          maxWidth,
          padding: 6,
        }}
      >
        <View className="flex-row items-center gap-1">
          {items.map((item) => (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              onLongPress={item.onLongPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: item.active }}
              accessibilityLabel={item.accessibilityLabel ?? item.label}
              className={`min-h-[50px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-2.5 py-1.5 ${
                item.active ? 'bg-primary' : 'bg-transparent'
              }`}
              style={({ pressed }) =>
                !item.active && pressed
                  ? {
                      backgroundColor: isDark
                        ? 'rgba(255, 255, 255, 0.08)'
                        : 'rgba(15, 23, 42, 0.06)',
                    }
                  : item.active && pressed
                    ? { opacity: 0.92 }
                    : undefined
              }
            >
              <MaterialIcons
                name={item.icon}
                size={20}
                color={item.active ? '#FFFFFF' : colors.inkMuted}
              />
              <Text
                numberOfLines={1}
                className={`text-[11px] leading-tight ${
                  item.active ? 'font-bold text-white' : 'font-semibold text-ink-muted'
                }`}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </GlassSurface>
    </View>
  );
}
