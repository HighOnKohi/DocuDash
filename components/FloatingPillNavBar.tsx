import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useState, type ComponentProps } from 'react';
import { Keyboard, Platform, Pressable, Text, View } from 'react-native';
import Animated, {
  FadeInUp,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface, type GlassSurfaceProps } from '@/components/GlassSurface';
import {
  MOTION_DURATION,
  SPRING_FLUID,
  SPRING_GENTLE,
  SPRING_SNAPPY,
} from '@/components/MotionPrimitives';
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
  blurTarget?: GlassSurfaceProps['blurTarget'];
}

interface FloatingPillTabItemProps {
  item: FloatingPillNavItem;
  showStaticPill: boolean;
  compact: boolean;
  primaryColor: string;
  inactiveIconColor: string;
  isDark: boolean;
}

function FloatingPillTabItem({
  item,
  showStaticPill,
  compact,
  primaryColor,
  inactiveIconColor,
  isDark,
}: FloatingPillTabItemProps) {
  const [isPressed, setIsPressed] = useState(false);
  const pressScale = useSharedValue(1);
  const iconScale = useSharedValue(item.active ? 1.06 : 1);

  useEffect(() => {
    pressScale.value = withSpring(isPressed ? 0.94 : 1, SPRING_SNAPPY);
  }, [isPressed, pressScale]);

  useEffect(() => {
    iconScale.value = withSpring(item.active ? 1.06 : 1, SPRING_SNAPPY);
  }, [item.active, iconScale]);

  const itemAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  const iconAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconScale.value }],
  }));

  return (
    <Animated.View style={[{ flex: 1, zIndex: 1 }, itemAnimatedStyle]}>
      <Pressable
        onPress={item.onPress}
        onLongPress={item.onLongPress}
        onPressIn={() => setIsPressed(true)}
        onPressOut={() => setIsPressed(false)}
        accessibilityRole="tab"
        accessibilityState={{ selected: item.active }}
        accessibilityLabel={item.accessibilityLabel ?? item.label}
        className={`min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1.5 ${
          compact ? 'px-1' : 'px-2.5'
        }`}
        style={({ pressed }) => [
          showStaticPill && item.active ? { backgroundColor: primaryColor } : null,
          !item.active && pressed
            ? {
                backgroundColor: isDark
                  ? 'rgba(255, 255, 255, 0.08)'
                  : 'rgba(15, 23, 42, 0.06)',
              }
            : null,
        ]}
      >
        <Animated.View style={iconAnimatedStyle}>
          <MaterialIcons
            name={item.icon}
            size={compact ? 18 : 20}
            color={item.active ? '#FFFFFF' : inactiveIconColor}
          />
        </Animated.View>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          className={`${compact ? 'text-[10px]' : 'text-[11px]'} leading-tight ${
            item.active ? 'font-bold text-white' : 'font-semibold text-ink-muted'
          }`}
        >
          {item.label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Floating Liquid Glass pill navigation bar anchored above the bottom safe area
 * with a fluid spring-sliding active pill indicator.
 */
export function FloatingPillNavBar({
  items,
  maxWidth = 430,
  blurTarget,
}: FloatingPillNavBarProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [rowWidth, setRowWidth] = useState(0);

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.active)
  );
  const tabCount = items.length;
  const compact = tabCount >= 5;
  const gapSize = compact ? 2 : 4;
  const tabWidth =
    rowWidth > 0 && tabCount > 0 ? (rowWidth - gapSize * (tabCount - 1)) / tabCount : 0;

  const indicatorX = useSharedValue(0);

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

  useEffect(() => {
    if (tabWidth > 0) {
      indicatorX.value = withSpring(activeIndex * (tabWidth + gapSize), SPRING_FLUID);
    }
  }, [activeIndex, tabWidth, gapSize, indicatorX]);

  const indicatorAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
  }));

  const hasMeasured = tabWidth > 0;
  const visible = !keyboardVisible && tabCount > 0;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: compact ? 10 : 16,
        right: compact ? 10 : 16,
        bottom: Math.max(insets.bottom, 12) + 8,
        zIndex: 50,
        alignItems: 'center',
      }}
    >
      {visible ? (
        <Animated.View
          entering={FadeInUp.duration(MOTION_DURATION.normal)
            .springify()
            .damping(SPRING_GENTLE.damping)
            .stiffness(220)}
          exiting={FadeOutDown.duration(MOTION_DURATION.fast)}
          style={{ width: '100%', maxWidth }}
        >
          <GlassSurface
            intensity="prominent"
            interactive
            borderRadius={9999}
            blurTarget={blurTarget}
            style={{ width: '100%', padding: compact ? 4 : 6 }}
          >
            <View
              onLayout={(event) => {
                const nextWidth = event.nativeEvent.layout.width;
                if (Math.abs(nextWidth - rowWidth) > 0.5) {
                  setRowWidth(nextWidth);
                }
              }}
              className="relative flex-row items-center"
              style={{ gap: gapSize }}
            >
              {hasMeasured ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    {
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: 0,
                      width: tabWidth,
                      borderRadius: 9999,
                      backgroundColor: colors.primary,
                      shadowColor: colors.primary,
                      shadowOpacity: isDark ? 0.45 : 0.25,
                      shadowRadius: 10,
                      shadowOffset: { width: 0, height: 3 },
                      elevation: 3,
                    },
                    indicatorAnimatedStyle,
                  ]}
                />
              ) : null}

              {items.map((item) => (
                <FloatingPillTabItem
                  key={item.key}
                  item={item}
                  showStaticPill={!hasMeasured}
                  compact={compact}
                  primaryColor={colors.primary}
                  inactiveIconColor={colors.inkMuted}
                  isDark={isDark}
                />
              ))}
            </View>
          </GlassSurface>
        </Animated.View>
      ) : null}
    </View>
  );
}
