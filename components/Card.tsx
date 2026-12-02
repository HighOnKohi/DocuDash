import type { PropsWithChildren, ReactNode } from 'react';
import { Text, View } from 'react-native';

import { FadeSlideIn, MOTION_DURATION } from '@/components/MotionPrimitives';

import { GlassSurface, type GlassIntensity } from './GlassSurface';

export interface CardProps extends PropsWithChildren {
  title?: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  glass?: boolean;
  glassIntensity?: GlassIntensity;
  animated?: boolean;
  delay?: number;
  className?: string;
}

export function Card({
  title,
  subtitle,
  rightSlot,
  glass = true,
  glassIntensity = 'regular',
  animated = true,
  delay = 0,
  className = '',
  children,
}: CardProps) {
  const inner = (
    <>
      {title || subtitle || rightSlot ? (
        <View className="mb-4 flex-row items-start justify-between gap-3">
          <View className="flex-1 gap-0.5">
            {title ? <Text className="text-base font-bold text-ink">{title}</Text> : null}
            {subtitle ? <Text className="text-sm text-ink-muted">{subtitle}</Text> : null}
          </View>
          {rightSlot ? <View>{rightSlot}</View> : null}
        </View>
      ) : null}
      {children}
    </>
  );

  const surface = glass ? (
    <GlassSurface intensity={glassIntensity} borderRadius={20}>
      <View className={`p-5 ${className}`}>{inner}</View>
    </GlassSurface>
  ) : (
    <View className={`rounded-2xl border border-border bg-surface p-5 ${className}`}>{inner}</View>
  );

  if (!animated) {
    return surface;
  }

  return (
    <FadeSlideIn delay={delay} duration={MOTION_DURATION.enter} direction="up">
      {surface}
    </FadeSlideIn>
  );
}
