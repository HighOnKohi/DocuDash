import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { GlassSurface } from '@/components/GlassSurface';
import { FadeSlideIn, MOTION_DURATION } from '@/components/MotionPrimitives';
import { useTheme } from '@/contexts/ThemeContext';

import { Button } from './Button';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  const { colors } = useTheme();

  return (
    <FadeSlideIn duration={MOTION_DURATION.normal} direction="none">
      <GlassSurface intensity="regular" borderRadius={20}>
        <View className="items-center justify-center gap-3 px-6 py-12">
          <ActivityIndicator size="large" color={colors.primary} />
          <Text className="text-sm font-medium text-ink-muted">{message}</Text>
        </View>
      </GlassSurface>
    </FadeSlideIn>
  );
}

export interface EmptyStateProps {
  icon: MaterialIconName;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  const { colors } = useTheme();

  return (
    <FadeSlideIn duration={MOTION_DURATION.enter} direction="up">
      <GlassSurface intensity="regular" borderRadius={20}>
        <View className="items-center gap-3 px-6 py-10">
          <View className="h-14 w-14 items-center justify-center rounded-full bg-primary-50">
            <MaterialIcons
              name={icon}
              size={28}
              color={colors.primary}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </View>
          <Text className="text-center text-base font-bold text-ink">{title}</Text>
          <Text className="max-w-sm text-center text-sm leading-5 text-ink-muted">
            {description}
          </Text>
          {actionLabel && onAction ? (
            <View className="mt-2 items-center">
              <Button label={actionLabel} onPress={onAction} size="sm" />
            </View>
          ) : null}
        </View>
      </GlassSurface>
    </FadeSlideIn>
  );
}

export interface BannerProps {
  message: string;
  title?: string;
  tone?: 'error' | 'info' | 'success' | 'warning';
  actionLabel?: string;
  onAction?: () => void;
}

export function Banner({
  message,
  title,
  tone = 'error',
  actionLabel,
  onAction,
}: BannerProps) {
  const { colors, isDark } = useTheme();

  const bannerTones: Record<
    NonNullable<BannerProps['tone']>,
    {
      tint: string;
      borderColor: string;
      title: string;
      text: string;
      icon: MaterialIconName;
      iconColor: string;
    }
  > = {
    error: {
      tint: isDark ? 'rgba(127, 29, 29, 0.36)' : 'rgba(254, 242, 242, 0.82)',
      borderColor: isDark ? 'rgba(248, 113, 113, 0.38)' : 'rgba(254, 202, 202, 0.9)',
      title: 'text-red-900 dark:text-red-200',
      text: 'text-red-800 dark:text-red-300',
      icon: 'error-outline',
      iconColor: colors.danger,
    },
    warning: {
      tint: isDark ? 'rgba(120, 53, 15, 0.36)' : 'rgba(255, 251, 235, 0.85)',
      borderColor: isDark ? 'rgba(251, 191, 36, 0.36)' : 'rgba(253, 230, 138, 0.9)',
      title: 'text-amber-900 dark:text-amber-200',
      text: 'text-amber-800 dark:text-amber-300',
      icon: 'warning-amber',
      iconColor: colors.warning,
    },
    success: {
      tint: isDark ? 'rgba(6, 78, 59, 0.36)' : 'rgba(236, 253, 245, 0.84)',
      borderColor: isDark ? 'rgba(52, 211, 153, 0.36)' : 'rgba(167, 243, 208, 0.9)',
      title: 'text-emerald-900 dark:text-emerald-200',
      text: 'text-emerald-800 dark:text-emerald-300',
      icon: 'check-circle-outline',
      iconColor: colors.success,
    },
    info: {
      tint: isDark ? 'rgba(12, 74, 110, 0.36)' : 'rgba(240, 249, 255, 0.84)',
      borderColor: isDark ? 'rgba(56, 189, 248, 0.36)' : 'rgba(186, 230, 253, 0.9)',
      title: 'text-sky-900 dark:text-sky-200',
      text: 'text-sky-800 dark:text-sky-300',
      icon: 'info-outline',
      iconColor: colors.info,
    },
  };

  const styles = bannerTones[tone];

  return (
    <FadeSlideIn duration={MOTION_DURATION.normal} direction="up">
      <GlassSurface
        intensity="subtle"
        borderRadius={16}
        tintColor={styles.tint}
        style={{ borderColor: styles.borderColor }}
      >
        <View className="gap-2 p-4" accessibilityRole="alert">
          <View className="flex-row items-start gap-2.5">
            <MaterialIcons
              name={styles.icon}
              size={20}
              color={styles.iconColor}
              style={{ marginTop: 1 }}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <View className="flex-1 gap-0.5">
              {title ? <Text className={`text-sm font-bold ${styles.title}`}>{title}</Text> : null}
              <Text className={`text-sm leading-5 ${styles.text}`}>{message}</Text>
            </View>
          </View>
          {actionLabel && onAction ? (
            <View className="pl-7">
              <Button label={actionLabel} onPress={onAction} variant="outline" size="sm" />
            </View>
          ) : null}
        </View>
      </GlassSurface>
    </FadeSlideIn>
  );
}
