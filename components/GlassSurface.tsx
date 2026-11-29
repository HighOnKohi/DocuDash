import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/contexts/ThemeContext';

export type GlassIntensity = 'subtle' | 'regular' | 'prominent';

export interface GlassSurfaceProps {
  intensity?: GlassIntensity;
  borderRadius?: number;
  interactive?: boolean;
  tintColor?: string;
  style?: StyleProp<ViewStyle>;
  className?: string;
  children?: ReactNode;
}

function getWebBlurPx(intensity: GlassIntensity): number {
  switch (intensity) {
    case 'subtle':
      return 12;
    case 'prominent':
      return 24;
    default:
      return 18;
  }
}

function getSurfaceFill(isDark: boolean, intensity: GlassIntensity, isWeb: boolean): string {
  if (isDark) {
    if (isWeb) {
      return intensity === 'subtle'
        ? 'rgba(17, 24, 39, 0.56)'
        : intensity === 'prominent'
          ? 'rgba(17, 24, 39, 0.78)'
          : 'rgba(17, 24, 39, 0.68)';
    }
    return intensity === 'subtle'
      ? 'rgba(17, 24, 39, 0.84)'
      : intensity === 'prominent'
        ? 'rgba(17, 24, 39, 0.94)'
        : 'rgba(17, 24, 39, 0.89)';
  }

  if (isWeb) {
    return intensity === 'subtle'
      ? 'rgba(255, 255, 255, 0.62)'
      : intensity === 'prominent'
        ? 'rgba(255, 255, 255, 0.82)'
        : 'rgba(255, 255, 255, 0.72)';
  }

  return intensity === 'subtle'
    ? 'rgba(255, 255, 255, 0.88)'
    : intensity === 'prominent'
      ? 'rgba(255, 255, 255, 0.96)'
      : 'rgba(255, 255, 255, 0.92)';
}

function getBorderColor(isDark: boolean, intensity: GlassIntensity): string {
  if (isDark) {
    return intensity === 'prominent'
      ? 'rgba(148, 163, 184, 0.24)'
      : 'rgba(148, 163, 184, 0.16)';
  }
  return intensity === 'prominent'
    ? 'rgba(255, 255, 255, 0.88)'
    : 'rgba(226, 232, 240, 0.85)';
}

function buildWebBackdropStyle(
  isDark: boolean,
  intensity: GlassIntensity,
  tintColor?: string
): ViewStyle {
  const blurPx = getWebBlurPx(intensity);
  const bg = tintColor ?? getSurfaceFill(isDark, intensity, true);
  const shadow = isDark
    ? '0 14px 36px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08)'
    : '0 14px 34px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.95)';

  return {
    backgroundColor: bg,
    backdropFilter: `blur(${blurPx}px) saturate(180%)`,
    WebkitBackdropFilter: `blur(${blurPx}px) saturate(180%)`,
    boxShadow: intensity === 'subtle' ? undefined : shadow,
  } as Record<string, unknown> as ViewStyle;
}

/**
 * Cross-platform frosted / liquid glass surface primitive:
 * - iOS (when supported): Apple Liquid Glass via `expo-glass-effect`
 * - Web: CSS `backdrop-filter: blur(...) saturate(180%)`
 * - Android / fallback: translucent luminous surface with soft elevation
 */
export function GlassSurface({
  intensity = 'regular',
  borderRadius = 20,
  interactive = false,
  tintColor,
  style,
  className,
  children,
}: GlassSurfaceProps) {
  const { isDark } = useTheme();
  const borderColor = getBorderColor(isDark, intensity);

  if (Platform.OS === 'ios' && isLiquidGlassAvailable()) {
    const nativeTint =
      tintColor ?? (isDark ? 'rgba(17, 24, 39, 0.42)' : 'rgba(255, 255, 255, 0.52)');
    return (
      <GlassView
        glassEffectStyle={intensity === 'subtle' ? 'clear' : 'regular'}
        isInteractive={interactive}
        tintColor={nativeTint}
        colorScheme={isDark ? 'dark' : 'light'}
        style={[
          {
            borderRadius,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor,
          },
          style,
        ]}
        className={className}
      >
        {children}
      </GlassView>
    );
  }

  if (Platform.OS === 'web') {
    const webStyle = buildWebBackdropStyle(isDark, intensity, tintColor);
    return (
      <View
        style={[
          {
            borderRadius,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor,
          },
          webStyle,
          style,
        ]}
        className={className}
      >
        {children}
      </View>
    );
  }

  const nativeFill = tintColor ?? getSurfaceFill(isDark, intensity, false);
  const elevated = intensity !== 'subtle';

  return (
    <View
      style={[
        {
          borderRadius,
          overflow: 'hidden',
          backgroundColor: nativeFill,
          borderWidth: 1,
          borderColor,
        },
        elevated
          ? {
              shadowColor: isDark ? '#000000' : '#0F172A',
              shadowOpacity: isDark ? 0.36 : 0.12,
              shadowRadius: intensity === 'prominent' ? 18 : 12,
              shadowOffset: { width: 0, height: 8 },
              elevation: intensity === 'prominent' ? 10 : 5,
            }
          : null,
        style,
      ]}
      className={className}
    >
      {children}
    </View>
  );
}
