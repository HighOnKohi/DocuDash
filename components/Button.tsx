import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Platform, Text, View, type ViewStyle } from 'react-native';

import { GlassSurface, type GlassIntensity } from '@/components/GlassSurface';
import { ScalePressable } from '@/components/MotionPrimitives';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'glass';
export type ButtonSize = 'lg' | 'md' | 'sm';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: MaterialIconName;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  disabled = false,
  fullWidth = false,
  accessibilityLabel,
}: ButtonProps) {
  const { colors, isDark } = useTheme();

  const variantStyles: Record<
    ButtonVariant,
    {
      container: string;
      text: string;
      iconColor: string;
      useGlass: boolean;
      glassIntensity?: GlassIntensity;
      glassTint?: string;
      glassBorder?: string;
    }
  > = {
    primary: {
      container: 'bg-primary border border-primary',
      text: 'text-white',
      iconColor: '#FFFFFF',
      useGlass: false,
    },
    secondary: {
      container: '',
      text: 'text-primary',
      iconColor: colors.primary,
      useGlass: true,
      glassIntensity: 'subtle',
      glassTint: isDark ? 'rgba(59, 106, 230, 0.16)' : 'rgba(238, 242, 255, 0.72)',
      glassBorder: isDark ? 'rgba(96, 165, 250, 0.36)' : 'rgba(1, 34, 127, 0.22)',
    },
    outline: {
      container: '',
      text: 'text-ink',
      iconColor: colors.ink,
      useGlass: true,
      glassIntensity: 'subtle',
      glassBorder: isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.45)',
    },
    ghost: {
      container: 'bg-transparent border border-transparent',
      text: 'text-primary',
      iconColor: colors.primary,
      useGlass: false,
    },
    danger: {
      container: '',
      text: 'text-red-700 dark:text-red-400',
      iconColor: colors.danger,
      useGlass: true,
      glassIntensity: 'subtle',
      glassTint: isDark ? 'rgba(239, 68, 68, 0.14)' : 'rgba(254, 242, 242, 0.78)',
      glassBorder: isDark ? 'rgba(248, 113, 113, 0.36)' : 'rgba(220, 38, 38, 0.28)',
    },
    glass: {
      container: '',
      text: 'text-ink',
      iconColor: colors.primary,
      useGlass: true,
      glassIntensity: 'regular',
    },
  };

  const styles = variantStyles[variant];
  const isDisabled = disabled || loading;
  const sizeClass =
    size === 'sm'
      ? 'min-h-[38px] px-3.5 py-2'
      : size === 'lg'
        ? 'min-h-[54px] px-6 py-3.5'
        : 'min-h-[46px] px-5 py-3';
  const textSizeClass = size === 'sm' ? 'text-sm' : size === 'lg' ? 'text-base font-bold' : 'text-base';
  const primaryWebSheen =
    variant === 'primary' && Platform.OS === 'web'
      ? ({
          boxShadow: isDark
            ? '0 6px 18px rgba(59, 106, 230, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.28)'
            : '0 6px 18px rgba(1, 34, 127, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.28)',
        } as Record<string, unknown> as ViewStyle)
      : undefined;

  const content = (
    <>
      {loading ? (
        <ActivityIndicator size="small" color={styles.iconColor} />
      ) : icon ? (
        <MaterialIcons
          name={icon}
          size={size === 'sm' ? 18 : size === 'lg' ? 22 : 20}
          color={styles.iconColor}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      ) : null}
      <Text className={`font-semibold ${textSizeClass} ${styles.text}`}>{label}</Text>
    </>
  );

  return (
    <ScalePressable
      onPress={onPress}
      disabled={isDisabled}
      pressedScale={0.97}
      containerStyle={fullWidth ? { width: '100%' } : { alignSelf: 'flex-start' }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={`${fullWidth ? 'w-full' : 'self-start'} ${isDisabled ? 'opacity-50' : ''}`}
    >
      {styles.useGlass ? (
        <GlassSurface
          intensity={styles.glassIntensity ?? 'subtle'}
          interactive={!isDisabled}
          borderRadius={12}
          tintColor={styles.glassTint}
          style={{
            ...(fullWidth ? { width: '100%' } : null),
            ...(styles.glassBorder ? { borderColor: styles.glassBorder } : null),
          }}
        >
          <View className={`flex-row items-center justify-center gap-2 ${sizeClass}`}>
            {content}
          </View>
        </GlassSurface>
      ) : (
        <View
          style={primaryWebSheen}
          className={`flex-row items-center justify-center gap-2 rounded-xl ${sizeClass} ${
            fullWidth ? 'w-full' : 'self-start'
          } ${styles.container}`}
        >
          {content}
        </View>
      )}
    </ScalePressable>
  );
}
