import { useEffect, useState, type ReactNode } from 'react';
import {
  Pressable,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  FadeInUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

/**
 * Unified DocuDash Motion System
 *
 * Calm, crisp, elderly-friendly motion tokens shared across Web, Android, and iOS.
 * System "Reduce Motion" is respected automatically via root `<ReducedMotionConfig>`.
 */
export const SPRING_SNAPPY = { damping: 22, stiffness: 320, mass: 0.72 } as const;
export const SPRING_FLUID = { damping: 24, stiffness: 220, mass: 0.85 } as const;
export const SPRING_GENTLE = { damping: 26, stiffness: 190, mass: 0.9 } as const;

export const MOTION_DURATION = {
  fast: 160,
  normal: 240,
  enter: 280,
  chart: 420,
} as const;

export const MOTION_STAGGER_MS = 35;

/** Computes a capped stagger delay so long lists never feel sluggish. */
export function getStaggerDelay(index: number, maxIndex = 8): number {
  return Math.min(Math.max(index, 0), maxIndex) * MOTION_STAGGER_MS;
}

/** Shared Reanimated modal dialog entrance used across Web, iOS, and Android. */
export function createModalEnterAnimation() {
  return FadeInDown.duration(MOTION_DURATION.normal)
    .springify()
    .damping(SPRING_GENTLE.damping)
    .stiffness(220);
}

/** Shared Reanimated entering animation factory for cards, panels, and banners. */
export function createEnterAnimation(options: {
  delay?: number;
  duration?: number;
  direction?: 'up' | 'down' | 'none';
} = {}) {
  const { delay = 0, duration = MOTION_DURATION.enter, direction = 'up' } = options;

  if (direction === 'none') {
    return FadeIn.delay(delay).duration(duration);
  }
  if (direction === 'down') {
    return FadeInUp.delay(delay)
      .duration(duration)
      .springify()
      .damping(SPRING_GENTLE.damping)
      .stiffness(SPRING_GENTLE.stiffness);
  }
  return FadeInDown.delay(delay)
    .duration(duration)
    .springify()
    .damping(SPRING_GENTLE.damping)
    .stiffness(SPRING_GENTLE.stiffness);
}

export interface ScalePressableProps extends Omit<PressableProps, 'style'> {
  pressedScale?: number;
  containerStyle?: StyleProp<ViewStyle>;
  pressableStyle?: PressableProps['style'];
  className?: string;
  children?: ReactNode;
}

/**
 * Tactile spring-scaled press wrapper keeping Reanimated transforms on an outer
 * `Animated.View` separate from NativeWind classes on the inner `Pressable`.
 */
export function ScalePressable({
  pressedScale = 0.97,
  disabled = false,
  onPressIn,
  onPressOut,
  containerStyle,
  pressableStyle,
  className,
  children,
  ...rest
}: ScalePressableProps) {
  const [isPressed, setIsPressed] = useState(false);
  const scale = useSharedValue(1);

  useEffect(() => {
    scale.value = withSpring(isPressed && !disabled ? pressedScale : 1, SPRING_SNAPPY);
  }, [isPressed, disabled, pressedScale, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  function handlePressIn(event: GestureResponderEvent) {
    if (!disabled) {
      setIsPressed(true);
    }
    onPressIn?.(event);
  }

  function handlePressOut(event: GestureResponderEvent) {
    setIsPressed(false);
    onPressOut?.(event);
  }

  return (
    <Animated.View style={[animatedStyle, containerStyle]}>
      <Pressable
        disabled={disabled}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        className={className}
        style={pressableStyle}
        {...rest}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export interface FadeSlideInProps {
  delay?: number;
  duration?: number;
  direction?: 'up' | 'down' | 'none';
  enableLayout?: boolean;
  style?: StyleProp<ViewStyle>;
  className?: string;
  children?: ReactNode;
}

/**
 * Smooth Reanimated entrance container (`FadeInDown` / `FadeInUp` / `FadeIn`)
 * with optional layout spring transitions when siblings reorder.
 */
export function FadeSlideIn({
  delay = 0,
  duration = MOTION_DURATION.enter,
  direction = 'up',
  enableLayout = false,
  style,
  className,
  children,
}: FadeSlideInProps) {
  const entering = createEnterAnimation({ delay, duration, direction });

  return (
    <Animated.View
      entering={entering}
      layout={
        enableLayout
          ? LinearTransition.springify()
              .damping(SPRING_FLUID.damping)
              .stiffness(SPRING_FLUID.stiffness)
          : undefined
      }
      style={style}
    >
      {className ? <View className={className}>{children}</View> : children}
    </Animated.View>
  );
}

export interface AnimatedScreenTransitionProps {
  routeKey: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * Consistent route-level entrance transition for `<Slot />` portal layouts
 * (`(admin)` and `(manager)`), ensuring every sidebar/pill switch animates smoothly.
 */
export function AnimatedScreenTransition({
  routeKey,
  style,
  children,
}: AnimatedScreenTransitionProps) {
  return (
    <Animated.View
      key={routeKey}
      entering={FadeIn.duration(MOTION_DURATION.normal)}
      style={[{ flex: 1 }, style]}
    >
      {children}
    </Animated.View>
  );
}

export interface StepTransitionViewProps {
  stepKey: string;
  direction?: 'forward' | 'backward' | 'none';
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * Directional page transition for paginated multi-step wizards
 * (Document Request, Registration, and Custom Form Builder).
 */
export function StepTransitionView({
  stepKey,
  direction = 'forward',
  style,
  children,
}: StepTransitionViewProps) {
  const entering =
    direction === 'none'
      ? FadeIn.duration(MOTION_DURATION.normal)
      : direction === 'backward'
        ? FadeInLeft.duration(MOTION_DURATION.normal)
            .springify()
            .damping(SPRING_GENTLE.damping)
            .stiffness(220)
        : FadeInRight.duration(MOTION_DURATION.normal)
            .springify()
            .damping(SPRING_GENTLE.damping)
            .stiffness(220);

  return (
    <Animated.View key={stepKey} entering={entering} style={style}>
      {children}
    </Animated.View>
  );
}

export interface AnimatedProgressFillProps {
  percent: number;
  color: string;
  height?: number;
  trackColor?: string;
  mode?: 'spring' | 'timing';
}

/**
 * Smoothly animated horizontal progress / chart fill bar that measures its own
 * track width so pixel-width animations stay butter-smooth on Android, iOS, and Web.
 */
export function AnimatedProgressFill({
  percent,
  color,
  height = 8,
  trackColor,
  mode = 'spring',
}: AnimatedProgressFillProps) {
  const [trackWidth, setTrackWidth] = useState(0);
  const clampedPct = Math.min(Math.max(percent, 0), 100);
  const fillWidth = useSharedValue(0);

  useEffect(() => {
    if (trackWidth <= 0) return;
    const targetPx = (trackWidth * clampedPct) / 100;
    fillWidth.value =
      mode === 'timing'
        ? withTiming(targetPx, {
            duration: MOTION_DURATION.chart,
            easing: Easing.out(Easing.cubic),
          })
        : withSpring(targetPx, SPRING_FLUID);
  }, [trackWidth, clampedPct, mode, fillWidth]);

  const fillStyle = useAnimatedStyle(() => ({
    width: fillWidth.value,
  }));

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - trackWidth) > 0.5) {
          setTrackWidth(w);
        }
      }}
      className={trackColor ? 'overflow-hidden rounded-full' : 'overflow-hidden rounded-full bg-border'}
      style={{
        height,
        ...(trackColor ? { backgroundColor: trackColor } : null),
      }}
    >
      <Animated.View
        style={[
          {
            height: '100%',
            borderRadius: 9999,
            backgroundColor: color,
          },
          fillStyle,
        ]}
      />
    </View>
  );
}

export interface AnimatedBarColumnProps {
  height: number;
  maxWidth: number;
  color: string;
  delay?: number;
}

/**
 * Smooth vertical bar column animation for daily activity bar charts.
 */
export function AnimatedBarColumn({
  height,
  maxWidth,
  color,
  delay = 0,
}: AnimatedBarColumnProps) {
  const animatedHeight = useSharedValue(0);

  useEffect(() => {
    const target = Math.max(height, 0);
    const timer =
      delay > 0
        ? setTimeout(() => {
            animatedHeight.value = withTiming(target, {
              duration: MOTION_DURATION.chart,
              easing: Easing.out(Easing.cubic),
            });
          }, delay)
        : null;

    if (!timer) {
      animatedHeight.value = withTiming(target, {
        duration: MOTION_DURATION.chart,
        easing: Easing.out(Easing.cubic),
      });
    }

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [height, delay, animatedHeight]);

  const barStyle = useAnimatedStyle(() => ({
    height: animatedHeight.value,
  }));

  return (
    <Animated.View
      style={[
        {
          width: '100%',
          maxWidth,
          borderRadius: 4,
          backgroundColor: color,
        },
        barStyle,
      ]}
    />
  );
}

export interface PulseDotProps {
  size?: number;
  color: string;
}

/**
 * Subtle breathing status dot for active live states (`ready`, `reviewing`, `Live`).
 */
export function PulseDot({ size = 7, color }: PulseDotProps) {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  useEffect(() => {
    scale.value = withRepeat(
      withSequence(withTiming(1.32, { duration: 950 }), withTiming(1, { duration: 950 })),
      -1,
      false
    );
    opacity.value = withRepeat(
      withSequence(withTiming(0.45, { duration: 950 }), withTiming(1, { duration: 950 })),
      -1,
      false
    );

    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        },
        animatedStyle,
      ]}
    />
  );
}
