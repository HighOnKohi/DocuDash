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
  FadeIn,
  FadeInDown,
  FadeInUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

export const SPRING_SNAPPY = { damping: 20, stiffness: 340, mass: 0.7 } as const;
export const SPRING_FLUID = { damping: 22, stiffness: 220, mass: 0.85 } as const;
export const SPRING_GENTLE = { damping: 24, stiffness: 170, mass: 0.9 } as const;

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
  duration = 320,
  direction = 'up',
  enableLayout = false,
  style,
  className,
  children,
}: FadeSlideInProps) {
  const entering =
    direction === 'none'
      ? FadeIn.delay(delay).duration(duration)
      : direction === 'down'
        ? FadeInUp.delay(delay).duration(duration).springify().damping(22).stiffness(220)
        : FadeInDown.delay(delay).duration(duration).springify().damping(22).stiffness(220);

  return (
    <Animated.View
      entering={entering}
      layout={enableLayout ? LinearTransition.springify().damping(22).stiffness(210) : undefined}
      style={style}
    >
      {className ? <View className={className}>{children}</View> : children}
    </Animated.View>
  );
}

export interface PulseDotProps {
  size?: number;
  color: string;
}

/**
 * Subtle breathing status dot for active live states (`ready`, `reviewing`).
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
