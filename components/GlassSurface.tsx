import { BlurTargetView, BlurView, type BlurTint } from 'expo-blur';
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassStyle,
} from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { cssInterop } from 'nativewind';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/contexts/ThemeContext';

if (Platform.OS === 'ios') {
  cssInterop(GlassView, { className: 'style' });
  cssInterop(GlassContainer, { className: 'style' });
}

export type GlassIntensity = 'subtle' | 'regular' | 'prominent';

export type BlurTargetViewRef = RefObject<ComponentRef<typeof View> | null>;

export type GlassBlurTargetSource = 'ambient' | 'content' | BlurTargetViewRef;

export interface GlassSurfaceProps {
  intensity?: GlassIntensity;
  effect?: Exclude<GlassStyle, 'none'>;
  borderRadius?: number;
  interactive?: boolean;
  specular?: boolean;
  animateStyle?: boolean;
  tintColor?: string;
  blurTarget?: GlassBlurTargetSource;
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

interface GlassBlurContextValue {
  ambientTargetRef: BlurTargetViewRef;
  contentTargetRef: BlurTargetViewRef;
}

const GlassBlurContext = createContext<GlassBlurContextValue | null>(null);

function isAndroidHardwareBlurSupported(): boolean {
  if (Platform.OS !== 'android') return false;
  return typeof Platform.Version === 'number' && Platform.Version >= 31;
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

function getNativeBlurIntensity(intensity: GlassIntensity): number {
  switch (intensity) {
    case 'subtle':
      return 28;
    case 'prominent':
      return 58;
    default:
      return 42;
  }
}

function getSurfaceFill(
  isDark: boolean,
  intensity: GlassIntensity,
  mode: 'web' | 'hardwareBlur' | 'translucentFallback'
): string {
  if (isDark) {
    if (mode === 'web') {
      return intensity === 'subtle'
        ? 'rgba(17, 24, 39, 0.54)'
        : intensity === 'prominent'
          ? 'rgba(17, 24, 39, 0.76)'
          : 'rgba(17, 24, 39, 0.66)';
    }
    if (mode === 'hardwareBlur') {
      return intensity === 'subtle'
        ? 'rgba(15, 23, 42, 0.36)'
        : intensity === 'prominent'
          ? 'rgba(15, 23, 42, 0.60)'
          : 'rgba(15, 23, 42, 0.48)';
    }
    return intensity === 'subtle'
      ? 'rgba(17, 24, 39, 0.78)'
      : intensity === 'prominent'
        ? 'rgba(17, 24, 39, 0.90)'
        : 'rgba(17, 24, 39, 0.84)';
  }

  if (mode === 'web') {
    return intensity === 'subtle'
      ? 'rgba(255, 255, 255, 0.58)'
      : intensity === 'prominent'
        ? 'rgba(255, 255, 255, 0.8)'
        : 'rgba(255, 255, 255, 0.7)';
  }
  if (mode === 'hardwareBlur') {
    return intensity === 'subtle'
      ? 'rgba(255, 255, 255, 0.44)'
      : intensity === 'prominent'
        ? 'rgba(255, 255, 255, 0.68)'
        : 'rgba(255, 255, 255, 0.56)';
  }
  return intensity === 'subtle'
    ? 'rgba(255, 255, 255, 0.80)'
    : intensity === 'prominent'
      ? 'rgba(255, 255, 255, 0.92)'
      : 'rgba(255, 255, 255, 0.86)';
}

function getBorderColor(isDark: boolean, intensity: GlassIntensity): string {
  if (isDark) {
    if (intensity === 'prominent') return 'rgba(148, 163, 184, 0.34)';
    if (intensity === 'regular') return 'rgba(148, 163, 184, 0.25)';
    return 'rgba(148, 163, 184, 0.20)';
  }
  if (intensity === 'prominent') return 'rgba(255, 255, 255, 0.94)';
  if (intensity === 'regular') return 'rgba(255, 255, 255, 0.86)';
  return 'rgba(203, 213, 225, 0.78)';
}

function getNativeBoxShadow(isDark: boolean, intensity: GlassIntensity): string | undefined {
  if (intensity === 'subtle') {
    return isDark
      ? '0px 4px 14px rgba(0, 0, 0, 0.28)'
      : '0px 4px 12px rgba(15, 23, 42, 0.08)';
  }
  if (intensity === 'prominent') {
    return isDark
      ? '0px 14px 30px rgba(0, 0, 0, 0.48)'
      : '0px 14px 28px rgba(15, 23, 42, 0.14)';
  }
  return isDark
    ? '0px 8px 20px rgba(0, 0, 0, 0.34)'
    : '0px 8px 18px rgba(15, 23, 42, 0.10)';
}

function buildWebBackdropStyle(
  isDark: boolean,
  intensity: GlassIntensity,
  tintColor?: string,
  specular = true
): ViewStyle {
  const blurPx = getWebBlurPx(intensity);
  const bg = tintColor ?? getSurfaceFill(isDark, intensity, 'web');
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
 * Full-bleed native radial-mesh canvas matching the Web glass backdrop so
 * blurred Android and iOS Liquid Glass surfaces refract rich depth and color.
 */
function AmbientGlassBackdrop() {
  const { isDark } = useTheme();
  const baseColor = isDark ? '#090E1A' : '#EEF3FC';
  const gradientPrefix = isDark ? 'dark' : 'light';

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: baseColor }]}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <RadialGradient id={`${gradientPrefix}-royal-top`} cx="12%" cy="10%" r="58%">
            <Stop
              offset="0%"
              stopColor={isDark ? '#3B6AE6' : '#01227F'}
              stopOpacity={isDark ? 0.34 : 0.16}
            />
            <Stop
              offset="55%"
              stopColor={isDark ? '#1D3FA3' : '#3B6AE6'}
              stopOpacity={isDark ? 0.14 : 0.06}
            />
            <Stop offset="100%" stopColor={baseColor} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={`${gradientPrefix}-amber-right`} cx="90%" cy="22%" r="52%">
            <Stop
              offset="0%"
              stopColor="#FBC128"
              stopOpacity={isDark ? 0.18 : 0.17}
            />
            <Stop
              offset="60%"
              stopColor="#FBC128"
              stopOpacity={isDark ? 0.06 : 0.05}
            />
            <Stop offset="100%" stopColor={baseColor} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={`${gradientPrefix}-royal-bottom`} cx="52%" cy="90%" r="60%">
            <Stop
              offset="0%"
              stopColor={isDark ? '#1D3FA3' : '#3B6AE6'}
              stopOpacity={isDark ? 0.28 : 0.15}
            />
            <Stop
              offset="58%"
              stopColor={isDark ? '#3B6AE6' : '#01227F'}
              stopOpacity={isDark ? 0.10 : 0.05}
            />
            <Stop offset="100%" stopColor={baseColor} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={baseColor} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradientPrefix}-royal-top)`} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradientPrefix}-amber-right)`} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradientPrefix}-royal-bottom)`} />
      </Svg>
    </View>
  );
}

export interface GlassBlurTargetProps {
  targetRef: BlurTargetViewRef;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: ViewProps['pointerEvents'];
  children?: ReactNode;
}

/**
 * Cross-platform wrapper registering a background/content subtree as a source
 * target for sibling Android `<GlassSurface>` hardware blur overlays.
 */
export function GlassBlurTarget({
  targetRef,
  style,
  pointerEvents,
  children,
}: GlassBlurTargetProps) {
  const { glassEffectsEnabled } = useTheme();
  if (Platform.OS === 'android' && glassEffectsEnabled) {
    return (
      <BlurTargetView ref={targetRef} style={style} pointerEvents={pointerEvents}>
        {children}
      </BlurTargetView>
    );
  }

  return (
    <View style={style} pointerEvents={pointerEvents}>
      {children}
    </View>
  );
}

interface AndroidModalEntry {
  id: string;
  onRequestClose: () => void;
  maxWidth: number;
  maxHeight: DimensionValue;
  height?: DimensionValue;
  borderColor?: string;
  padding?: number;
  children: ReactNode;
}

const androidModalMap = new Map<string, AndroidModalEntry>();
const androidModalListeners = new Set<() => void>();
let androidModalSnapshot: AndroidModalEntry[] = [];

function emitAndroidModalChange(): void {
  androidModalSnapshot = Array.from(androidModalMap.values());
  for (const listener of androidModalListeners) {
    listener();
  }
}

function upsertAndroidModalEntry(entry: AndroidModalEntry): void {
  androidModalMap.set(entry.id, entry);
  emitAndroidModalChange();
}

function removeAndroidModalEntry(id: string): void {
  if (androidModalMap.delete(id)) {
    emitAndroidModalChange();
  }
}

function subscribeAndroidModals(listener: () => void): () => void {
  androidModalListeners.add(listener);
  return () => {
    androidModalListeners.delete(listener);
  };
}

function getAndroidModalSnapshot(): AndroidModalEntry[] {
  return androidModalSnapshot;
}

function AndroidModalDialog({ entry }: { entry: AndroidModalEntry }) {
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
    >
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 16,
          paddingVertical: 24,
        }}
        pointerEvents="box-none"
      >
        <Animated.View
          entering={FadeInDown.duration(240).springify().damping(22).stiffness(240)}
          style={{
            width: '100%',
            maxWidth: entry.maxWidth,
            maxHeight: entry.maxHeight,
            ...(entry.height ? { height: entry.height } : null),
          }}
        >
          <GlassSurface
            intensity="prominent"
            blurTarget="content"
            borderRadius={22}
            style={{
              width: '100%',
              ...(entry.height ? { height: '100%' } : { maxHeight: '100%' }),
              ...(entry.borderColor ? { borderColor: entry.borderColor } : null),
            }}
          >
            {entry.padding ? <View style={{ padding: entry.padding }}>{entry.children}</View> : entry.children}
          </GlassSurface>
        </Animated.View>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * Renders active `<GlassModal>` dialogs inside the main Android Activity window
 * as a sibling of `contentTargetRef` so `expo-blur` can genuinely blur the live
 * screen content behind the modal backdrop.
 */
function GlassModalPortalHost({
  contentTargetRef,
}: {
  contentTargetRef: BlurTargetViewRef;
}) {
  const entries = useSyncExternalStore(
    subscribeAndroidModals,
    getAndroidModalSnapshot,
    getAndroidModalSnapshot
  );
  const { isDark, themeVars } = useTheme();
  const hardwareBlurSupported = isAndroidHardwareBlurSupported();

  useEffect(() => {
    if (Platform.OS !== 'android' || entries.length === 0) {
      return;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const topEntry = entries[entries.length - 1];
      if (topEntry) {
        topEntry.onRequestClose();
        return true;
      }
      return false;
    });

    return () => {
      subscription.remove();
    };
  }, [entries]);

  if (Platform.OS !== 'android' || entries.length === 0) {
    return null;
  }

  const backdropTint: BlurTint = isDark ? 'dark' : 'light';

  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        themeVars,
        {
          zIndex: 900,
          backgroundColor: isDark ? 'rgba(2, 6, 23, 0.50)' : 'rgba(15, 23, 42, 0.34)',
        },
      ]}
    >
      {hardwareBlurSupported ? (
        <BlurView
          blurTarget={contentTargetRef}
          blurMethod="dimezisBlurViewSdk31Plus"
          blurReductionFactor={4}
          intensity={34}
          tint={backdropTint}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}

      {entries.map((entry) => (
        <AndroidModalDialog key={entry.id} entry={entry} />
      ))}
    </View>
  );
}

export interface GlassBlurProviderProps {
  children: ReactNode;
  overlays?: ReactNode;
}

/**
 * Root Liquid Glass coordinator providing:
 * - Native ambient radial-mesh backdrop behind transparent screens
 * - Registered `BlurTargetView` refs for Android 12+ hardware blur
 * - Same-window Android `GlassModalPortalHost` for frosted modal backdrops
 */
export function GlassBlurProvider({ children, overlays }: GlassBlurProviderProps) {
  const { glassEffectsEnabled } = useTheme();
  const ambientTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const contentTargetRef = useRef<ComponentRef<typeof View> | null>(null);

  const contextValue = useMemo<GlassBlurContextValue>(
    () => ({
      ambientTargetRef,
      contentTargetRef,
    }),
    []
  );

  if (!glassEffectsEnabled || Platform.OS === 'web') {
    return (
      <>
        {children}
        {overlays}
      </>
    );
  }

  if (Platform.OS !== 'android') {
    return (
      <View style={{ flex: 1 }}>
        <AmbientGlassBackdrop />
        {children}
        {overlays}
      </View>
    );
  }

  return (
    <GlassBlurContext.Provider value={contextValue}>
      <View style={{ flex: 1 }}>
        <BlurTargetView
          ref={ambientTargetRef}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <AmbientGlassBackdrop />
        </BlurTargetView>

        <BlurTargetView ref={contentTargetRef} style={{ flex: 1 }}>
          {children}
        </BlurTargetView>

        {overlays}

        <GlassModalPortalHost contentTargetRef={contentTargetRef} />
      </View>
    </GlassBlurContext.Provider>
  );
}

/**
 * Cross-platform Liquid Glass / frosted surface primitive:
 * - iOS 26+ (when Liquid Glass is available): Apple Liquid Glass via `expo-glass-effect`
 * - Android 12+ (API 31+): hardware-accelerated RenderEffect `BlurView` + translucent tint + specular `LinearGradient` sheen
 * - Web: layered specular CSS `backdrop-filter: blur(...) saturate(200%) contrast(104%)`
 */
export function GlassSurface({
  intensity = 'regular',
  effect,
  borderRadius = 20,
  interactive = false,
  specular = true,
  animateStyle = false,
  tintColor,
  blurTarget = 'ambient',
  style,
  className,
  children,
}: GlassSurfaceProps) {
  const { isDark, colors, glassEffectsEnabled } = useTheme();
  const blurContext = useContext(GlassBlurContext);
  const borderColor = getBorderColor(isDark, intensity);
  const resolvedEffect: Exclude<GlassStyle, 'none'> =
    effect ?? (intensity === 'subtle' ? 'clear' : 'regular');

  if (!glassEffectsEnabled) {
    const solidFill = tintColor ?? colors.surface;
    const solidShadow =
      intensity === 'prominent'
        ? isDark
          ? '0px 10px 24px rgba(0, 0, 0, 0.42)'
          : '0px 10px 24px rgba(15, 23, 42, 0.12)'
        : intensity === 'regular'
          ? isDark
            ? '0px 4px 12px rgba(0, 0, 0, 0.24)'
            : '0px 4px 12px rgba(15, 23, 42, 0.06)'
          : undefined;

    return (
      <View
        style={[
          {
            position: 'relative',
            borderRadius,
            overflow: 'hidden',
            backgroundColor: solidFill,
            borderWidth: 1,
            borderColor: colors.border,
            ...(solidShadow ? { boxShadow: solidShadow } : null),
          },
          style,
        ]}
        className={className}
      >
        {children}
      </View>
    );
  }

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

  const isAndroid = Platform.OS === 'android';
  const androidHardwareBlur = isAndroidHardwareBlurSupported();
  const resolvedBlurTargetRef: BlurTargetViewRef | null =
    blurTarget === 'content'
      ? (blurContext?.contentTargetRef ?? null)
      : blurTarget === 'ambient'
        ? (blurContext?.ambientTargetRef ?? null)
        : blurTarget;

  const canRenderHardwareBlur = isAndroid
    ? Boolean(androidHardwareBlur && resolvedBlurTargetRef)
    : Platform.OS === 'ios';

  const nativeFill =
    tintColor ??
    getSurfaceFill(isDark, intensity, canRenderHardwareBlur ? 'hardwareBlur' : 'translucentFallback');
  const nativeBlurIntensity = getNativeBlurIntensity(intensity);
  const nativeTintMode: BlurTint = isDark ? 'dark' : 'light';
  const nativeShadow = getNativeBoxShadow(isDark, intensity);

  const gradientColors = isDark
    ? (['rgba(255, 255, 255, 0.14)', 'rgba(255, 255, 255, 0.0)', 'rgba(255, 255, 255, 0.04)'] as const)
    : (['rgba(255, 255, 255, 0.48)', 'rgba(255, 255, 255, 0.0)', 'rgba(255, 255, 255, 0.18)'] as const);
  const gradientLocations = [0, 0.48, 1] as const;

  return (
    <View
      style={[
        {
          position: 'relative',
          borderRadius,
          overflow: 'hidden',
          borderWidth: 1,
          borderColor,
          ...(nativeShadow ? { boxShadow: nativeShadow } : null),
        },
        style,
      ]}
      className={className}
    >
      {canRenderHardwareBlur ? (
        isAndroid && resolvedBlurTargetRef ? (
          <BlurView
            blurTarget={resolvedBlurTargetRef}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurReductionFactor={4}
            intensity={nativeBlurIntensity}
            tint={nativeTintMode}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : (
          <BlurView
            intensity={nativeBlurIntensity}
            tint={nativeTintMode}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        )
      ) : null}

      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: nativeFill }]}
      />

      {specular ? (
        <>
          <LinearGradient
            pointerEvents="none"
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            locations={gradientLocations}
            colors={gradientColors}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: 1,
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.22)'
                : 'rgba(255, 255, 255, 0.92)',
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              height: 1,
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.05)'
                : 'rgba(15, 23, 42, 0.06)',
            }}
          />
        </>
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
  const { glassEffectsEnabled } = useTheme();
  if (glassEffectsEnabled && isNativeLiquidGlassReady()) {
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
 * Ambient radial mesh canvas style:
 * - When glass effects are disabled: solid `colors.surfaceMuted` across all platforms
 * - When enabled on Web: multi-stop radial CSS gradients over fixed canvas
 * - When enabled on Native (iOS & Android): transparent background revealing root `AmbientGlassBackdrop`
 */
export function useGlassCanvasStyle(): ViewStyle {
  const { isDark, colors, glassEffectsEnabled } = useTheme();

  return useMemo<ViewStyle>(() => {
    if (!glassEffectsEnabled) {
      return { backgroundColor: colors.surfaceMuted };
    }

    if (Platform.OS !== 'web') {
      return { backgroundColor: 'transparent' };
    }

    const backgroundImage = isDark
      ? 'radial-gradient(720px circle at 10% 8%, rgba(59, 106, 230, 0.16), transparent 60%), radial-gradient(600px circle at 90% 14%, rgba(251, 193, 40, 0.08), transparent 58%), radial-gradient(760px circle at 52% 96%, rgba(29, 63, 163, 0.14), transparent 62%)'
      : 'radial-gradient(720px circle at 10% 8%, rgba(1, 34, 127, 0.08), transparent 60%), radial-gradient(600px circle at 90% 14%, rgba(251, 193, 40, 0.09), transparent 58%), radial-gradient(760px circle at 52% 96%, rgba(59, 106, 230, 0.07), transparent 62%)';

    return {
      backgroundColor: isDark ? '#090E1A' : '#F4F7FC',
      backgroundImage,
      backgroundAttachment: 'fixed',
    } as Record<string, unknown> as ViewStyle;
  }, [isDark, colors.surfaceMuted, glassEffectsEnabled]);
}

/**
 * Translucent inner tile/well style for selectable options and recessed panels
 * nested inside a Liquid Glass `<Card>` or `<GlassSurface>`.
 */
export function getNestedGlassTileStyle(isDark: boolean, selected = false): ViewStyle {
  if (selected) {
    return {
      backgroundColor: isDark ? 'rgba(59, 106, 230, 0.22)' : 'rgba(238, 242, 255, 0.72)',
      borderColor: isDark ? '#3B6AE6' : '#01227F',
    };
  }

  return {
    backgroundColor: isDark ? 'rgba(15, 23, 42, 0.40)' : 'rgba(255, 255, 255, 0.48)',
    borderColor: isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(203, 213, 225, 0.75)',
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
 * Unified Liquid Glass modal dialog wrapper enforcing `themeVars` inside
 * portals, backdrop blur on Web and Android (via same-window `GlassModalPortalHost`),
 * Reanimated spring entrance, and `prominent` Liquid Glass surface styling.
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
  const { themeVars, glassEffectsEnabled } = useTheme();
  const modalId = useId();
  const useAndroidPortal = Platform.OS === 'android' && glassEffectsEnabled;

  useEffect(() => {
    if (!useAndroidPortal) {
      removeAndroidModalEntry(modalId);
      return;
    }
    if (!visible) {
      removeAndroidModalEntry(modalId);
      return;
    }

    upsertAndroidModalEntry({
      id: modalId,
      onRequestClose,
      maxWidth,
      maxHeight,
      height,
      borderColor,
      padding,
      children,
    });
  }, [
    useAndroidPortal,
    modalId,
    visible,
    onRequestClose,
    maxWidth,
    maxHeight,
    height,
    borderColor,
    padding,
    children,
  ]);

  useEffect(() => {
    return () => {
      removeAndroidModalEntry(modalId);
    };
  }, [modalId]);

  if (useAndroidPortal) {
    return null;
  }

  const webBlurBackdrop =
    Platform.OS === 'web' && glassEffectsEnabled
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
