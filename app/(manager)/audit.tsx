import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useMemo, useState, type ComponentProps } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { KpiStatTile, LiveStatusPill } from '@/components/AnalyticsCharts';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { FLOATING_NAV_CLEARANCE } from '@/components/FloatingPillNavBar';
import { GlassGroup, GlassSurface, useGlassCanvasStyle } from '@/components/GlassSurface';
import { ScalePressable } from '@/components/MotionPrimitives';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import { formatAuditAction, formatDateTime } from '@/constants/format';
import { useManagerData } from '@/contexts/ManagerDataContext';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

type ManagerAuditCategory = 'all' | 'manager' | 'requests' | 'payments' | 'privacy';

const CATEGORIES: { key: ManagerAuditCategory; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'manager', label: 'Manager' },
  { key: 'requests', label: 'Requests & Pickups' },
  { key: 'payments', label: 'Payments' },
  { key: 'privacy', label: 'Privacy & Accounts' },
];

function classifyEntry(action: string): Exclude<ManagerAuditCategory, 'all'> {
  if (action.startsWith('manager_') && action !== 'manager_user_deleted') return 'manager';
  if (action.startsWith('payment_')) return 'payments';
  if (
    action === 'attachment_viewed' ||
    action === 'attachments_purged' ||
    action === 'account_deleted' ||
    action === 'manager_user_deleted' ||
    action === 'barangay_updated'
  ) {
    return 'privacy';
  }
  return 'requests';
}

function getAuditVisual(
  action: string,
  colors: { primary: string; success: string; warning: string; danger: string; info: string }
): { icon: MaterialIconName; color: string } {
  if (action.startsWith('manager_') && action !== 'manager_user_deleted') {
    return { icon: 'admin-panel-settings', color: colors.primary };
  }
  if (
    action === 'pickup_verified' ||
    action === 'payment_verified' ||
    action === 'request_approved'
  ) {
    return { icon: 'verified', color: colors.success };
  }
  if (
    action === 'request_rejected' ||
    action === 'payment_rejected' ||
    action === 'account_deleted' ||
    action === 'manager_user_deleted'
  ) {
    return { icon: 'gpp-maybe', color: colors.danger };
  }
  if (action === 'attachment_viewed' || action === 'attachments_purged') {
    return { icon: 'policy', color: colors.warning };
  }
  if (action.startsWith('payment_')) {
    return { icon: 'payments', color: colors.primary };
  }
  if (action.startsWith('slot_')) {
    return { icon: 'event-available', color: colors.info };
  }
  return { icon: 'history', color: colors.primary };
}

export default function ManagerAuditTrailScreen() {
  const { colors, isDark } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const { data, loading, refreshing, error, lastSyncedAt, refresh } = useManagerData();

  const [category, setCategory] = useState<ManagerAuditCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const allLogs = useMemo(() => data?.auditLogs ?? [], [data?.auditLogs]);

  const counts = useMemo(() => {
    const map: Record<ManagerAuditCategory, number> = {
      all: allLogs.length,
      manager: 0,
      requests: 0,
      payments: 0,
      privacy: 0,
    };
    for (const entry of allLogs) {
      map[classifyEntry(entry.action)] += 1;
    }
    return map;
  }, [allLogs]);

  const filteredLogs = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return allLogs.filter((entry) => {
      if (category !== 'all' && classifyEntry(entry.action) !== category) {
        return false;
      }
      if (!needle) return true;
      const metaText = JSON.stringify(entry.metadata ?? {}).toLowerCase();
      return (
        entry.action.toLowerCase().includes(needle) ||
        formatAuditAction(entry.action).toLowerCase().includes(needle) ||
        metaText.includes(needle)
      );
    });
  }, [allLogs, category, searchQuery]);

  if (loading && !data) {
    return (
      <View className="flex-1 p-6">
        <LoadingState message="Loading platform audit trail..." />
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-surface-muted"
      style={glassCanvasStyle}
      contentContainerStyle={{ padding: 20, paddingBottom: FLOATING_NAV_CLEARANCE, gap: 18 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refresh({ silent: true })}
          tintColor={colors.primary}
        />
      }
    >
      {/* Header */}
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <View className="flex-1 gap-1">
          <View className="flex-row flex-wrap items-center gap-2.5">
            <Text className="text-2xl font-extrabold text-ink">Platform Audit Trail</Text>
            <LiveStatusPill lastSyncedAt={lastSyncedAt} />
          </View>
          <Text className="text-sm text-ink-muted">
            Append-only, PII-free operational ledger across all DocuDash modules.
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <Button
            label="Analytics"
            variant="outline"
            size="sm"
            icon="bar-chart"
            onPress={() => router.replace('/(manager)/analytics')}
          />
          <Button
            label="Refresh"
            variant="outline"
            size="sm"
            icon="refresh"
            loading={refreshing}
            onPress={() => void refresh({ silent: true })}
          />
        </View>
      </View>

      {error ? (
        <Banner
          tone="error"
          title="Unable to sync platform audit trail"
          message={error}
          actionLabel="Retry"
          onAction={() => void refresh()}
        />
      ) : null}

      <GlassSurface
        intensity="subtle"
        borderRadius={16}
        tintColor={isDark ? 'rgba(6, 78, 59, 0.3)' : 'rgba(236, 253, 245, 0.84)'}
        style={{
          borderColor: isDark ? 'rgba(52, 211, 153, 0.34)' : 'rgba(167, 243, 208, 0.9)',
        }}
      >
        <View className="flex-row items-center gap-2.5 px-4 py-3">
          <MaterialIcons name="verified-user" size={18} color={colors.success} />
          <Text className="flex-1 text-xs leading-5 text-emerald-900 dark:text-emerald-200">
            RA 10173 Sanitized Ledger: Resident emails, storage paths, phone numbers, and personal
            addresses are automatically stripped before audit entries reach the App Manager portal.
          </Text>
        </View>
      </GlassSurface>

      {/* Summary KPIs */}
      <GlassGroup spacing={12} className="flex-row flex-wrap gap-3">
        <KpiStatTile
          label="Recent Events"
          value={counts.all}
          hint="Latest 200 immutable logs"
          icon="history"
          tone="primary"
        />
        <KpiStatTile
          label="Manager Actions"
          value={counts.manager}
          hint="Roles, LGU onboarding & catalog"
          icon="admin-panel-settings"
        />
        <KpiStatTile
          label="Requests & Payments"
          value={counts.requests + counts.payments}
          hint={`${counts.requests} lifecycle · ${counts.payments} payment`}
          icon="assignment"
          tone="success"
        />
        <KpiStatTile
          label="Privacy & Retention"
          value={counts.privacy}
          hint="Purges, ID views & deletions"
          icon="policy"
          tone="warning"
        />
      </GlassGroup>

      {/* Filter & Entries */}
      <Card
        title="System Event Stream"
        subtitle="Updates automatically as actions occur across Barangay Admin and Resident portals."
      >
        <View className="gap-4">
          <View className="flex-row flex-wrap items-center justify-between gap-3">
            <GlassGroup spacing={8} className="flex-row flex-wrap gap-2">
              {CATEGORIES.map((item) => {
                const selected = category === item.key;
                if (selected) {
                  return (
                    <ScalePressable
                      key={item.key}
                      onPress={() => setCategory(item.key)}
                      pressedScale={0.96}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      className="rounded-full border border-primary bg-primary px-3 py-1.5"
                    >
                      <Text className="text-xs font-semibold text-white">
                        {item.label} ({counts[item.key]})
                      </Text>
                    </ScalePressable>
                  );
                }
                return (
                  <ScalePressable
                    key={item.key}
                    onPress={() => setCategory(item.key)}
                    pressedScale={0.96}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <GlassSurface intensity="subtle" interactive borderRadius={9999}>
                      <View className="px-3 py-1.5">
                        <Text className="text-xs font-semibold text-ink-muted">
                          {item.label} ({counts[item.key]})
                        </Text>
                      </View>
                    </GlassSurface>
                  </ScalePressable>
                );
              })}
            </GlassGroup>

            <View className="min-w-[230px] flex-1 flex-row items-center gap-2 rounded-lg border border-border-strong bg-surface px-3 lg:max-w-xs">
              <MaterialIcons name="search" size={18} color={colors.inkSubtle} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search action or metadata..."
                placeholderTextColor={colors.inkSubtle}
                className="min-h-[38px] flex-1 py-1.5 text-sm text-ink"
                accessibilityLabel="Search platform audit logs"
              />
              {searchQuery ? (
                <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                  <MaterialIcons name="close" size={16} color={colors.inkSubtle} />
                </Pressable>
              ) : null}
            </View>
          </View>

          {filteredLogs.length === 0 ? (
            <EmptyState
              icon="history"
              title={allLogs.length === 0 ? 'No audit events yet' : 'No matching audit events'}
              description={
                allLogs.length === 0
                  ? 'Administrative and compliance events will stream here once recorded.'
                  : 'Try clearing your search filter or selecting All.'
              }
              actionLabel={allLogs.length > 0 ? 'Reset Filters' : undefined}
              onAction={
                allLogs.length > 0
                  ? () => {
                      setCategory('all');
                      setSearchQuery('');
                    }
                  : undefined
              }
            />
          ) : (
            <View className="gap-2.5">
              {filteredLogs.map((entry) => {
                const visual = getAuditVisual(entry.action, colors);
                const metaPairs = Object.entries(entry.metadata ?? {}).filter(
                  ([, val]) => val !== undefined && val !== null && val !== ''
                );

                return (
                  <View
                    key={entry.id}
                    className="gap-2 rounded-xl border border-border bg-surface-muted px-3.5 py-3"
                  >
                    <View className="flex-row flex-wrap items-start justify-between gap-2">
                      <View className="min-w-[200px] flex-1 flex-row items-start gap-2.5">
                        <View
                          className="mt-0.5 h-8 w-8 items-center justify-center rounded-lg"
                          style={{ backgroundColor: visual.color + '1A' }}
                        >
                          <MaterialIcons name={visual.icon} size={17} color={visual.color} />
                        </View>
                        <View className="flex-1 gap-0.5">
                          <View className="flex-row flex-wrap items-center gap-2">
                            <Text className="text-sm font-bold text-ink">
                              {formatAuditAction(entry.action)}
                            </Text>
                            <View className="rounded-md bg-surface px-1.5 py-0.5">
                              <Text className="font-mono text-[10px] text-ink-subtle">
                                {entry.action}
                              </Text>
                            </View>
                          </View>
                          <Text className="text-xs text-ink-subtle">
                            {formatDateTime(entry.createdAt)} ·{' '}
                            {entry.hasActor ? 'Authenticated Actor' : 'System / Automated'}
                          </Text>
                        </View>
                      </View>
                    </View>

                    {metaPairs.length > 0 ? (
                      <View className="flex-row flex-wrap gap-1.5 pl-10">
                        {metaPairs.map(([key, value]) => (
                          <View
                            key={key}
                            className="rounded-md border border-border bg-surface px-2 py-0.5"
                          >
                            <Text className="text-[11px] text-ink-muted">
                              {key}:{' '}
                              <Text className="font-semibold text-ink">
                                {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                              </Text>
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </Card>
    </ScrollView>
  );
}
