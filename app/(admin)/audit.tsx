import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react';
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
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useLiveSync } from '@/hooks/useLiveSync';
import { listAuditLogs, subscribeToAuditLogs } from '@/services/auditService';
import { toServiceError } from '@/services/supabase';
import type { AuditLog } from '@/types/database';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

type AuditCategory = 'all' | 'requests' | 'payments' | 'pickups' | 'privacy' | 'office';

const AUDIT_CATEGORIES: { key: AuditCategory; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'requests', label: 'Requests' },
  { key: 'payments', label: 'Payments' },
  { key: 'pickups', label: 'Pickups' },
  { key: 'privacy', label: 'Privacy & Files' },
  { key: 'office', label: 'Office & Admin' },
];

const PAGE_SIZE = 100;

function classifyAuditAction(action: string): Exclude<AuditCategory, 'all'> {
  if (action.startsWith('payment_')) return 'payments';
  if (action.startsWith('slot_') || action === 'pickup_verified') return 'pickups';
  if (
    action === 'attachment_viewed' ||
    action === 'attachments_purged' ||
    action === 'account_deleted' ||
    action === 'manager_user_deleted'
  ) {
    return 'privacy';
  }
  if (action === 'barangay_updated' || action.startsWith('manager_')) return 'office';
  return 'requests';
}

function getAuditVisual(
  action: string,
  colors: { primary: string; success: string; warning: string; danger: string; info: string; inkMuted: string }
): { icon: MaterialIconName; color: string } {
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
    return { icon: 'visibility', color: colors.warning };
  }
  if (action.startsWith('payment_')) {
    return { icon: 'payments', color: colors.primary };
  }
  if (action.startsWith('slot_')) {
    return { icon: 'event-available', color: colors.info };
  }
  if (action === 'barangay_updated' || action.startsWith('manager_')) {
    return { icon: 'admin-panel-settings', color: colors.primary };
  }
  if (action === 'notification_dispatched') {
    return { icon: 'notifications-active', color: colors.info };
  }
  return { icon: 'history', color: colors.primary };
}

export default function AdminAuditTrailScreen() {
  const { profile } = useAuth();
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const barangayId = profile?.barangay_id ?? null;

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [category, setCategory] = useState<AuditCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadLatest = useCallback(async (options: { silent?: boolean; limit?: number } = {}) => {
    if (!options.silent) setLoading(true);
    try {
      const targetLimit = Math.min(Math.max(options.limit ?? PAGE_SIZE, PAGE_SIZE), 200);
      const rows = await listAuditLogs({ limit: targetLimit, offset: 0 });
      setLogs(rows);
      setHasMore(rows.length >= targetLimit && targetLimit < 200);
      setErrorMessage(null);
    } catch (error) {
      if (!options.silent) {
        setErrorMessage(toServiceError(error, 'Unable to load barangay audit trail.').message);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const subscribeAudit = useCallback((notify: () => void) => {
    return subscribeToAuditLogs(notify);
  }, []);

  const { lastSyncedAt, markSynced } = useLiveSync({
    onSync: () => loadLatest({ silent: true, limit: Math.max(PAGE_SIZE, logs.length) }),
    subscribe: subscribeAudit,
  });

  useEffect(() => {
    let active = true;
    void listAuditLogs({ limit: PAGE_SIZE, offset: 0 })
      .then((rows) => {
        if (!active) return;
        setLogs(rows);
        setHasMore(rows.length >= PAGE_SIZE);
        setErrorMessage(null);
        markSynced();
      })
      .catch((error) => {
        if (!active) return;
        setErrorMessage(toServiceError(error, 'Unable to load barangay audit trail.').message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [markSynced]);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const extra = await listAuditLogs({ limit: PAGE_SIZE, offset: logs.length });
      setLogs((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const row of extra) {
          if (!seen.has(row.id)) merged.push(row);
        }
        return merged;
      });
      setHasMore(extra.length >= PAGE_SIZE);
    } catch (error) {
      setErrorMessage(toServiceError(error, 'Unable to load older audit events.').message);
    } finally {
      setLoadingMore(false);
    }
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<AuditCategory, number> = {
      all: logs.length,
      requests: 0,
      payments: 0,
      pickups: 0,
      privacy: 0,
      office: 0,
    };
    for (const entry of logs) {
      counts[classifyAuditAction(entry.action)] += 1;
    }
    return counts;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (category !== 'all' && classifyAuditAction(entry.action) !== category) {
        return false;
      }
      if (!needle) return true;
      const metaText = JSON.stringify(entry.metadata ?? {}).toLowerCase();
      return (
        entry.action.toLowerCase().includes(needle) ||
        formatAuditAction(entry.action).toLowerCase().includes(needle) ||
        (entry.request_id ?? '').toLowerCase().includes(needle) ||
        metaText.includes(needle)
      );
    });
  }, [logs, category, searchQuery]);

  return (
    <ScrollView
      className="flex-1 bg-surface-muted"
      style={glassCanvasStyle}
      contentContainerStyle={{ padding: 24, paddingBottom: FLOATING_NAV_CLEARANCE }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadLatest({ silent: true, limit: Math.max(PAGE_SIZE, logs.length) });
          }}
          tintColor={colors.primary}
        />
      }
    >
      <View className="mx-auto w-full max-w-6xl gap-6">
        {/* Header */}
        <View className="flex-row flex-wrap items-center justify-between gap-4">
          <View className="gap-1.5">
            <View className="flex-row flex-wrap items-center gap-2.5">
              <Text className="text-2xl font-bold text-ink">Barangay Audit Trail</Text>
              <LiveStatusPill lastSyncedAt={lastSyncedAt} />
            </View>
            <Text className="text-sm text-ink-muted">
              {profile?.barangay_name
                ? `Exclusive compliance ledger for ${profile.barangay_name}${
                    profile.city_municipality ? `, ${profile.city_municipality}` : ''
                  } — other barangays' events are strictly isolated.`
                : 'Append-only compliance ledger scoped exclusively to your assigned barangay.'}
            </Text>
          </View>
          <View className="flex-row flex-wrap items-center gap-2.5">
            <Button
              label="Analytics"
              variant="outline"
              size="sm"
              icon="bar-chart"
              onPress={() => router.replace('/(admin)/analytics')}
            />
            <Button
              label="Refresh"
              variant="outline"
              size="sm"
              icon="refresh"
              loading={refreshing}
              onPress={() => {
                setRefreshing(true);
                void loadLatest({ silent: true, limit: Math.max(PAGE_SIZE, logs.length) });
              }}
            />
          </View>
        </View>

        {/* Summary KPIs */}
        <GlassGroup spacing={12} className="flex-row flex-wrap gap-3">
          <KpiStatTile
            label="Loaded Events"
            value={categoryCounts.all}
            hint="Immutable append-only ledger"
            icon="history"
            tone="primary"
          />
          <KpiStatTile
            label="Request Actions"
            value={categoryCounts.requests}
            hint="Submissions, reviews & approvals"
            icon="assignment"
          />
          <KpiStatTile
            label="Payments & Pickups"
            value={categoryCounts.payments + categoryCounts.pickups}
            hint={`${categoryCounts.payments} payment · ${categoryCounts.pickups} pickup`}
            icon="verified"
            tone="success"
          />
          <KpiStatTile
            label="Privacy & Files"
            value={categoryCounts.privacy}
            hint="60s ID views, purges & erasures"
            icon="policy"
            tone="warning"
          />
        </GlassGroup>

        {!barangayId ? (
          <Banner
            tone="warning"
            title="Barangay Office Not Linked"
            message="Audit events are strictly isolated per barangay. Link your admin account to your barangay in Barangay Office to view your barangay's audit ledger."
            actionLabel="Link Barangay Office"
            onAction={() => router.replace('/(admin)/barangay')}
          />
        ) : null}

        {errorMessage ? (
          <Banner
            tone="error"
            message={errorMessage}
            actionLabel="Retry"
            onAction={() => void loadLatest()}
          />
        ) : null}

        {/* Filter & Log List */}
        <Card
          title="Audit Events"
          subtitle="Newest events first. Click a Request ID badge to open its full case record."
        >
          <View className="gap-4">
            <View className="flex-row flex-wrap items-center justify-between gap-3">
              <GlassGroup spacing={8} className="flex-row flex-wrap gap-2">
                {AUDIT_CATEGORIES.map((item) => {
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
                          {item.label} ({categoryCounts[item.key]})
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
                            {item.label} ({categoryCounts[item.key]})
                          </Text>
                        </View>
                      </GlassSurface>
                    </ScalePressable>
                  );
                })}
              </GlassGroup>

              <View className="min-w-[240px] flex-1 flex-row items-center gap-2 rounded-lg border border-border-strong bg-surface px-3 lg:max-w-xs">
                <MaterialIcons name="search" size={18} color={colors.inkSubtle} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search action, request ID, metadata..."
                  placeholderTextColor={colors.inkSubtle}
                  className="min-h-[38px] flex-1 py-1.5 text-sm text-ink"
                  accessibilityLabel="Search audit logs"
                />
                {searchQuery ? (
                  <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                    <MaterialIcons name="close" size={16} color={colors.inkSubtle} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            {loading ? (
              <LoadingState message="Loading audit trail..." />
            ) : filteredLogs.length === 0 ? (
              <EmptyState
                icon="history"
                title={logs.length === 0 ? 'No audit events recorded yet' : 'No matching audit events'}
                description={
                  logs.length === 0
                    ? 'Lifecycle actions, signed file previews, and verifications will stream here live.'
                    : 'Clear your search query or switch category filters to inspect other events.'
                }
                actionLabel={logs.length > 0 ? 'Reset Filters' : undefined}
                onAction={
                  logs.length > 0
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
                      className="gap-2 rounded-xl border border-border bg-surface-muted p-3.5"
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
                              {formatDateTime(entry.created_at)}
                              {entry.actor_id ? ` · Actor #${entry.actor_id.slice(0, 8)}` : ' · System'}
                            </Text>
                          </View>
                        </View>

                        {entry.request_id ? (
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: '/(admin)/requests/[id]',
                                params: { id: entry.request_id! },
                              })
                            }
                            accessibilityRole="button"
                            className="flex-row items-center gap-1 rounded-full border border-primary-200 bg-primary-50 px-2.5 py-1"
                          >
                            <Text className="font-mono text-[11px] font-bold text-primary">
                              Request #{entry.request_id.slice(0, 8)}
                            </Text>
                            <MaterialIcons name="chevron-right" size={14} color={colors.primary} />
                          </Pressable>
                        ) : null}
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
                                  {typeof value === 'object'
                                    ? JSON.stringify(value)
                                    : String(value)}
                                </Text>
                              </Text>
                            </View>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  );
                })}

                {hasMore ? (
                  <View className="pt-2">
                    <Button
                      label="Load Older Events"
                      variant="outline"
                      size="sm"
                      icon="expand-more"
                      loading={loadingMore}
                      onPress={() => void handleLoadMore()}
                      fullWidth
                    />
                  </View>
                ) : null}
              </View>
            )}
          </View>
        </Card>
      </View>
    </ScrollView>
  );
}
