import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassStyle,
} from 'expo-glass-effect';
import { cssInterop } from 'nativewind';
import { useMemo, type ReactNode } from 'react';
import {
  Modal,
  Platform,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useTheme } from '@/contexts/ThemeContext';

if (Platform.OS === 'ios') {
  cssInterop(GlassView, { className: 'style' });
  cssInterop(GlassContainer, { className: 'style' });
}

export type GlassIntensity = 'subtle' | 'regular' | 'prominent';

export interface GlassSurfaceProps {
  intensity?: GlassIntensity;
  effect?: Exclude<GlassStyle, 'none'>;
  borderRadius?: number;
  interactive?: boolean;
  specular?: boolean;
  animateStyle?: boolean;
  tintColor?: string;
  style?: StyleProp<ViewStyle>;
  className?: string;
  children?: ReactNode;
}

export interface GlassGroupProps {
  spacing?: number;
  style?: StyleProp<ViewStyle>;
  className?: string;
  children?: ReactNode;
}

export function isNativeLiquidGlassReady(): boolean {
  if (Platform.OS !== 'ios') return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

function getWebBlurPx(intensity: GlassIntensity): number {
  switch (intensity) {
    case 'subtle':
      return 14;
    case 'prominent':
      return 26;
    default:
      return 20;
  }
}

function getSurfaceFill(isDark: boolean, intensity: GlassIntensity, isWeb: boolean): string {
  if (isDark) {
    if (isWeb) {
      return intensity === 'subtle'
        ? 'rgba(17, 24, 39, 0.54)'
        : intensity === 'prominent'
          ? 'rgba(17, 24, 39, 0.76)'
          : 'rgba(17, 24, 39, 0.66)';
    }
    return intensity === 'subtle'
      ? 'rgba(17, 24, 39, 0.84)'
      : intensity === 'prominent'
        ? 'rgba(17, 24, 39, 0.94)'
        : 'rgba(17, 24, 39, 0.89)';
  }

  if (isWeb) {
    return intensity === 'subtle'
      ? 'rgba(255, 255, 255, 0.58)'
      : intensity === 'prominent'
        ? 'rgba(255, 255, 255, 0.8)'
        : 'rgba(255, 255, 255, 0.7)';
  }

  return intensity === 'subtle'
    ? 'rgba(255, 255, 255, 0.88)'
    : intensity === 'prominent'
      ? 'rgba(255, 255, 255, 0.96)'
      : 'rgba(255, 255, 255, 0.92)';
}

function getBorderColor(isDark: boolean, intensity: GlassIntensity): string {
  if (isDark) {
    if (intensity === 'prominent') return 'rgba(148, 163, 184, 0.30)';
    if (intensity === 'regular') return 'rgba(148, 163, 184, 0.23)';
    return 'rgba(148, 163, 184, 0.18)';
  }
  if (intensity === 'prominent') return 'rgba(255, 255, 255, 0.92)';
  if (intensity === 'regular') return 'rgba(203, 213, 225, 0.82)';
  return 'rgba(203, 213, 225, 0.72)';
}

function buildWebBackdropStyle(
  isDark: boolean,
  intensity: GlassIntensity,
  tintColor?: string,
  specular = true
): ViewStyle {
  const blurPx = getWebBlurPx(intensity);
  const bg = tintColor ?? getSurfaceFill(isDark, intensity, true);
  const darkHighlightAlpha = intensity === 'subtle' ? 0.12 : 0.16;
  const topHighlight = specular
    ? isDark
      ? `inset 0 1px 0 rgba(255, 255, 255, ${darkHighlightAlpha}), inset 0 -1px 0 rgba(255, 255, 255, 0.04)`
      : 'inset 0 1.5px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(15, 23, 42, 0.04)'
    : '';
  const outerShadow =
    intensity === 'subtle'
      ? isDark
        ? '0 4px 16px rgba(0, 0, 0, 0.26)'
        : '0 4px 14px rgba(15, 23, 42, 0.06)'
      : isDark
        ? '0 16px 38px rgba(0, 0, 0, 0.48)'
        : '0 16px 36px rgba(15, 23, 42, 0.12)';
  const combinedShadow = topHighlight ? `${outerShadow}, ${topHighlight}` : outerShadow;

  return {
    backgroundColor: bg,
    backdropFilter: `blur(${blurPx}px) saturate(200%) contrast(104%)`,
    WebkitBackdropFilter: `blur(${blurPx}px) saturate(200%) contrast(104%)`,
    boxShadow: combinedShadow,
    transition: 'background-color 220ms ease, box-shadow 220ms ease, transform 200ms ease',
  } as Record<string, unknown> as ViewStyle;
}

/**
 * Cross-platform Liquid Glass / frosted surface primitive:
 * - iOS 26+ (when Liquid Glass is available): Apple Liquid Glass via `expo-glass-effect`
 * - Web: layered specular CSS `backdrop-filter: blur(...) saturate(200%) contrast(104%)`
 * - Android / fallback: translucent luminous surface with top specular highlight & ambient elevation
 */
export function GlassSurface({
  intensity = 'regular',
  effect,
  borderRadius = 20,
  interactive = false,
  specular = true,
  animateStyle = false,
  tintColor,
  style,
  className,
  children,
}: GlassSurfaceProps) {
  const { isDark } = useTheme();
  const borderColor = getBorderColor(isDark, intensity);
  const resolvedEffect: Exclude<GlassStyle, 'none'> =
    effect ?? (intensity === 'subtle' ? 'clear' : 'regular');

  if (isNativeLiquidGlassReady()) {
    const nativeTint =
      tintColor ?? (isDark ? 'rgba(17, 24, 39, 0.42)' : 'rgba(255, 255, 255, 0.52)');
    return (
      <GlassView
        glassEffectStyle={
          animateStyle
            ? { style: resolvedEffect, animate: true, animationDuration: 0.25 }
            : resolvedEffect
        }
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
    const webStyle = buildWebBackdropStyle(isDark, intensity, tintColor, specular);
    const sheenStyle = specular
      ? ({
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundImage: isDark
            ? 'linear-gradient(135deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.0) 48%, rgba(255,255,255,0.03) 100%)'
            : 'linear-gradient(135deg, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0.0) 52%, rgba(255,255,255,0.16) 100%)',
        } as Record<string, unknown> as ViewStyle)
      : null;

    return (
      <View
        style={[
          {
            position: 'relative',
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
        {sheenStyle ? <View pointerEvents="none" style={sheenStyle} /> : null}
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
          position: 'relative',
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
      {specular ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 1,
            backgroundColor: isDark
              ? 'rgba(255, 255, 255, 0.14)'
              : 'rgba(255, 255, 255, 0.85)',
          }}
        />
      ) : null}
      {children}
    </View>
  );
}

/**
 * Container allowing adjacent `GlassSurface` nodes to merge fluidly on iOS 26+
 * Liquid Glass (`GlassContainer`), while laying out cleanly on Android & Web.
 */
export function GlassGroup({ spacing = 10, style, className, children }: GlassGroupProps) {
  if (isNativeLiquidGlassReady()) {
    return (
      <GlassContainer spacing={spacing} style={style} className={className}>
        {children}
      </GlassContainer>
    );
  }

  return (
    <View style={style} className={className}>
      {children}
    </View>
  );
}

/**
 * Ambient radial mesh canvas style for Web so Liquid Glass cards refract depth
 * consistently across every route instead of sitting over flat solid fills.
 */
export function useGlassCanvasStyle(): ViewStyle | undefined {
  const { isDark } = useTheme();

  return useMemo<ViewStyle | undefined>(() => {
    if (Platform.OS !== 'web') {
      return undefined;
    }

    const backgroundImage = isDark
      ? 'radial-gradient(720px circle at 10% 8%, rgba(59, 106, 230, 0.16), transparent 60%), radial-gradient(600px circle at 90% 14%, rgba(251, 193, 40, 0.08), transparent 58%), radial-gradient(760px circle at 52% 96%, rgba(29, 63, 163, 0.14), transparent 62%)'
      : 'radial-gradient(720px circle at 10% 8%, rgba(1, 34, 127, 0.08), transparent 60%), radial-gradient(600px circle at 90% 14%, rgba(251, 193, 40, 0.09), transparent 58%), radial-gradient(760px circle at 52% 96%, rgba(59, 106, 230, 0.07), transparent 62%)';

    return {
      backgroundColor: isDark ? '#090E1A' : '#F4F7FC',
      backgroundImage,
      backgroundAttachment: 'fixed',
    } as Record<string, unknown> as ViewStyle;
  }, [isDark]);
}

/**
 * Translucent inner tile/well style for selectable options and recessed panels
 * nested inside a Liquid Glass `<Card>` or `<GlassSurface>`.
 */
export function getNestedGlassTileStyle(isDark: boolean, selected = false): ViewStyle {
  if (selected) {
    return {
      backgroundColor: isDark ? 'rgba(59, 106, 230, 0.18)' : 'rgba(238, 242, 255, 0.82)',
      borderColor: isDark ? '#3B6AE6' : '#01227F',
    };
  }

  return {
    backgroundColor: isDark ? 'rgba(15, 23, 42, 0.44)' : 'rgba(255, 255, 255, 0.54)',
    borderColor: isDark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(203, 213, 225, 0.75)',
  };
}

export interface GlassModalProps {
  visible: boolean;
  onRequestClose: () => void;
  maxWidth?: number;
  maxHeight?: DimensionValue;
  height?: DimensionValue;
  borderColor?: string;
  padding?: number;
  children: ReactNode;
}

/**
 * Unified Liquid Glass modal dialog wrapper enforcing `themeVars` inside RN
 * portals, subtle backdrop blur on Web, Reanimated spring entrance, and
 * `prominent` Liquid Glass surface styling across all portals.
 */
export function GlassModal({
  visible,
  onRequestClose,
  maxWidth = 448,
  maxHeight = '88%',
  height,
  borderColor,
  padding,
  children,
}: GlassModalProps) {
  const { themeVars } = useTheme();
  const webBlurBackdrop =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as Record<string, unknown> as ViewStyle)
      : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onRequestClose}>
      <View
        style={[themeVars, webBlurBackdrop]}
        className="flex-1 items-center justify-center bg-black/55 px-4 py-6"
      >
        <Animated.View
          entering={FadeInDown.duration(240).springify().damping(22).stiffness(240)}
          style={{
            width: '100%',
            maxWidth,
            maxHeight,
            ...(height ? { height } : null),
          }}
        >
          <GlassSurface
            intensity="prominent"
            borderRadius={22}
            style={{
              width: '100%',
              ...(height ? { height: '100%' } : { maxHeight: '100%' }),
              ...(borderColor ? { borderColor } : null),
            }}
          >
            {padding ? <View style={{ padding }}>{children}</View> : children}
          </GlassSurface>
        </Animated.View>
      </View>
    </Modal>
  );
}
