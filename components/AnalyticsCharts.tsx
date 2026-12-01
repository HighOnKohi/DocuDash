import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { Text, View } from 'react-native';

import { GlassSurface } from '@/components/GlassSurface';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

function formatSyncTime(date: Date | null | undefined): string | null {
  if (!date) return null;
  try {
    return new Intl.DateTimeFormat('en-PH', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

export function LiveStatusPill({
  lastSyncedAt,
  label = 'Live',
}: {
  lastSyncedAt?: Date | null;
  label?: string;
}) {
  const { isDark } = useTheme();
  const formattedTime = formatSyncTime(lastSyncedAt);

  return (
    <View
      className="flex-row items-center gap-1.5 self-start rounded-full border px-2.5 py-1"
      style={{
        backgroundColor: isDark ? 'rgba(6, 78, 59, 0.36)' : 'rgba(236, 253, 245, 0.92)',
        borderColor: isDark ? 'rgba(52, 211, 153, 0.36)' : 'rgba(167, 243, 208, 0.95)',
      }}
    >
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 9999,
          backgroundColor: '#10B981',
        }}
      />
      <Text className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
        {formattedTime ? `${label} · ${formattedTime}` : `${label} sync on`}
      </Text>
    </View>
  );
}

export type StatTone = 'default' | 'primary' | 'success' | 'warning' | 'danger';

export function KpiStatTile({
  label,
  value,
  hint,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: MaterialIconName;
  tone?: StatTone;
}) {
  const { colors, isDark } = useTheme();

  const iconColor = {
    default: colors.inkMuted,
    primary: colors.primary,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  }[tone];

  const toneStyle = {
    default: { tint: undefined, borderColor: undefined },
    primary: {
      tint: isDark ? 'rgba(59, 106, 230, 0.16)' : 'rgba(238, 242, 255, 0.78)',
      borderColor: isDark ? 'rgba(96, 165, 250, 0.36)' : 'rgba(1, 34, 127, 0.22)',
    },
    success: {
      tint: isDark ? 'rgba(6, 78, 59, 0.34)' : 'rgba(236, 253, 245, 0.82)',
      borderColor: isDark ? 'rgba(52, 211, 153, 0.34)' : 'rgba(167, 243, 208, 0.88)',
    },
    warning: {
      tint: isDark ? 'rgba(120, 53, 15, 0.34)' : 'rgba(255, 251, 235, 0.82)',
      borderColor: isDark ? 'rgba(251, 191, 36, 0.34)' : 'rgba(253, 230, 138, 0.88)',
    },
    danger: {
      tint: isDark ? 'rgba(127, 29, 29, 0.34)' : 'rgba(254, 242, 242, 0.84)',
      borderColor: isDark ? 'rgba(248, 113, 113, 0.34)' : 'rgba(254, 202, 202, 0.9)',
    },
  }[tone];

  return (
    <GlassSurface
      intensity="subtle"
      borderRadius={16}
      tintColor={toneStyle.tint}
      style={{
        minWidth: 158,
        flex: 1,
        ...(toneStyle.borderColor ? { borderColor: toneStyle.borderColor } : null),
      }}
    >
      <View className="gap-1 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-xs font-semibold uppercase tracking-wider text-ink-subtle">
            {label}
          </Text>
          <MaterialIcons name={icon} size={18} color={iconColor} />
        </View>
        <Text className="mt-0.5 text-2xl font-extrabold text-ink">{value}</Text>
        {hint ? <Text className="text-xs text-ink-muted">{hint}</Text> : null}
      </View>
    </GlassSurface>
  );
}

export interface HorizontalBarItem {
  key: string;
  label: string;
  value: number;
  formattedValue?: string;
  subtitle?: string;
  color?: string;
}

export function HorizontalBarList({
  items,
  total,
  mode = 'share',
  emptyText = 'No data recorded yet.',
}: {
  items: HorizontalBarItem[];
  total?: number;
  mode?: 'share' | 'relative';
  emptyText?: string;
}) {
  const { colors } = useTheme();

  if (items.length === 0) {
    return <Text className="text-xs text-ink-muted">{emptyText}</Text>;
  }

  const computedTotal = total ?? items.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  const maxVal = items.reduce((m, item) => Math.max(m, item.value), 0);

  return (
    <View className="gap-3">
      {items.map((item) => {
        const sharePct =
          computedTotal > 0 ? Math.round((Math.max(0, item.value) / computedTotal) * 100) : 0;
        const barWidthPct =
          mode === 'relative'
            ? maxVal > 0
              ? (Math.max(0, item.value) / maxVal) * 100
              : 0
            : computedTotal > 0
              ? (Math.max(0, item.value) / computedTotal) * 100
              : 0;

        return (
          <View key={item.key} className="gap-1">
            <View className="flex-row items-baseline justify-between gap-2">
              <View className="flex-1">
                <Text className="text-sm font-semibold text-ink" numberOfLines={1}>
                  {item.label}
                </Text>
                {item.subtitle ? (
                  <Text className="text-[11px] text-ink-subtle" numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                ) : null}
              </View>
              <Text className="text-xs font-bold text-ink">
                {item.formattedValue ?? item.value}
                {mode === 'share' && computedTotal > 0 ? (
                  <Text className="font-medium text-ink-subtle"> ({sharePct}%)</Text>
                ) : null}
              </Text>
            </View>
            <View className="h-2 overflow-hidden rounded-full bg-border">
              <View
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(Math.max(barWidthPct, item.value > 0 ? 3 : 0), 100)}%`,
                  backgroundColor: item.color ?? colors.primary,
                }}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

export interface DailyChartBucket {
  date: string;
  label: string;
  primary: number;
  secondary?: number;
}

export function DailyBarChart({
  buckets,
  primaryLabel,
  secondaryLabel,
  primaryColor,
  secondaryColor,
  height = 132,
}: {
  buckets: DailyChartBucket[];
  primaryLabel: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  height?: number;
}) {
  const { colors } = useTheme();
  const pColor = primaryColor ?? colors.primary;
  const sColor = secondaryColor ?? colors.accent;

  const maxValue = Math.max(
    1,
    ...buckets.map((b) => Math.max(b.primary, b.secondary ?? 0))
  );

  const primaryTotal = buckets.reduce((sum, b) => sum + b.primary, 0);
  const secondaryTotal = buckets.reduce((sum, b) => sum + (b.secondary ?? 0), 0);

  return (
    <View className="gap-3">
      {/* Legend */}
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="flex-row flex-wrap items-center gap-4">
          <View className="flex-row items-center gap-1.5">
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                backgroundColor: pColor,
              }}
            />
            <Text className="text-xs font-semibold text-ink-muted">
              {primaryLabel} ({primaryTotal})
            </Text>
          </View>
          {secondaryLabel ? (
            <View className="flex-row items-center gap-1.5">
              <View
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 3,
                  backgroundColor: sColor,
                }}
              />
              <Text className="text-xs font-semibold text-ink-muted">
                {secondaryLabel} ({secondaryTotal})
              </Text>
            </View>
          ) : null}
        </View>
        <Text className="text-[11px] font-medium text-ink-subtle">Peak: {maxValue}/day</Text>
      </View>

      {/* Bars */}
      <View
        className="flex-row items-end gap-1.5 rounded-xl border border-border bg-surface-muted px-2.5 pb-2.5 pt-4"
        style={{ minHeight: height + 44 }}
      >
        {buckets.map((bucket, idx) => {
          const pHeight =
            bucket.primary > 0 ? Math.max(6, Math.round((bucket.primary / maxValue) * height)) : 3;
          const sHeight =
            bucket.secondary !== undefined
              ? bucket.secondary > 0
                ? Math.max(6, Math.round((bucket.secondary / maxValue) * height))
                : 3
              : 0;

          // Keep date labels uncluttered on 14-day mobile view by showing every 2nd label + last
          const showLabel =
            buckets.length <= 7 || idx % 2 === 0 || idx === buckets.length - 1;

          return (
            <View key={bucket.date} className="flex-1 items-center gap-1.5">
              <View className="w-full flex-row items-end justify-center gap-0.5" style={{ height }}>
                <View className="flex-1 items-center justify-end">
                  {bucket.primary > 0 ? (
                    <Text className="mb-0.5 text-[9px] font-bold text-ink-subtle">
                      {bucket.primary}
                    </Text>
                  ) : null}
                  <View
                    style={{
                      width: '100%',
                      maxWidth: secondaryLabel ? 12 : 20,
                      height: pHeight,
                      borderRadius: 4,
                      backgroundColor: bucket.primary > 0 ? pColor : colors.border,
                    }}
                  />
                </View>

                {secondaryLabel ? (
                  <View className="flex-1 items-center justify-end">
                    {(bucket.secondary ?? 0) > 0 ? (
                      <Text className="mb-0.5 text-[9px] font-bold text-ink-subtle">
                        {bucket.secondary}
                      </Text>
                    ) : null}
                    <View
                      style={{
                        width: '100%',
                        maxWidth: 12,
                        height: sHeight,
                        borderRadius: 4,
                        backgroundColor: (bucket.secondary ?? 0) > 0 ? sColor : colors.border,
                      }}
                    />
                  </View>
                ) : null}
              </View>

              <Text
                numberOfLines={1}
                className="text-[9px] font-medium text-ink-subtle"
                style={{ opacity: showLabel ? 1 : 0 }}
              >
                {bucket.label}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
