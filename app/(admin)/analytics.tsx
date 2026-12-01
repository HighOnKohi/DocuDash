import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';

import {
  DailyBarChart,
  HorizontalBarList,
  KpiStatTile,
  LiveStatusPill,
} from '@/components/AnalyticsCharts';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { FLOATING_NAV_CLEARANCE } from '@/components/FloatingPillNavBar';
import { GlassGroup, GlassSurface, useGlassCanvasStyle } from '@/components/GlassSurface';
import { ScalePressable } from '@/components/MotionPrimitives';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import {
  addDaysToDate,
  formatDateTime,
  formatFee,
  formatTimeWindow,
} from '@/constants/format';
import { useTheme } from '@/contexts/ThemeContext';
import { useLiveSync } from '@/hooks/useLiveSync';
import { listDeletedAccountRecords } from '@/services/auditService';
import { listAllRequests, subscribeToAllRequests } from '@/services/requestService';
import {
  getTodayManilaDate,
  listPickupSlots,
  subscribeToPickupSlots,
} from '@/services/scheduleService';
import { toServiceError } from '@/services/supabase';
import type {
  DeletedAccountRecord,
  PickupSlot,
  RequestWithDetails,
} from '@/types/database';

type DateRangeKey = '7d' | '30d' | 'all';

const DATE_RANGES: { key: DateRangeKey; label: string }[] = [
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'all', label: 'All Time' },
];

function toManilaDateKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatShortDayLabel(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

function formatTurnaround(avgHours: number | null): string {
  if (avgHours === null || !Number.isFinite(avgHours)) return '—';
  if (avgHours < 1) {
    return `${Math.max(1, Math.round(avgHours * 60))}m`;
  }
  if (avgHours < 48) {
    return `${avgHours.toFixed(1)}h`;
  }
  return `${(avgHours / 24).toFixed(1)}d`;
}

export default function AdminAnalyticsScreen() {
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const todayManila = useMemo(() => getTodayManilaDate(), []);

  const [range, setRange] = useState<DateRangeKey>('30d');
  const [requests, setRequests] = useState<RequestWithDetails[]>([]);
  const [slots, setSlots] = useState<PickupSlot[]>([]);
  const [deletedRecords, setDeletedRecords] = useState<DeletedAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadAnalytics = useCallback(async (options: { silent?: boolean } = {}) => {
    if (!options.silent) setLoading(true);
    try {
      const [reqRows, slotRows, archivedRows] = await Promise.all([
        listAllRequests({ limit: 500, ascending: false }),
        listPickupSlots({}),
        listDeletedAccountRecords(100),
      ]);
      setRequests(reqRows);
      setSlots(slotRows);
      setDeletedRecords(archivedRows);
      setErrorMessage(null);
    } catch (error) {
      if (!options.silent) {
        setErrorMessage(toServiceError(error, 'Unable to load barangay analytics.').message);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const subscribeAnalytics = useCallback((notify: () => void) => {
    const unsubReqs = subscribeToAllRequests(notify);
    const unsubSlots = subscribeToPickupSlots(notify);
    return () => {
      unsubReqs();
      unsubSlots();
    };
  }, []);

  const { lastSyncedAt, markSynced } = useLiveSync({
    onSync: () => loadAnalytics({ silent: true }),
    subscribe: subscribeAnalytics,
  });

  useEffect(() => {
    let active = true;
    void Promise.all([
      listAllRequests({ limit: 500, ascending: false }),
      listPickupSlots({}),
      listDeletedAccountRecords(100),
    ])
      .then(([reqRows, slotRows, archivedRows]) => {
        if (!active) return;
        setRequests(reqRows);
        setSlots(slotRows);
        setDeletedRecords(archivedRows);
        setErrorMessage(null);
        markSynced();
      })
      .catch((error) => {
        if (!active) return;
        setErrorMessage(toServiceError(error, 'Unable to load barangay analytics.').message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [markSynced]);

  const cutoffDate = useMemo(() => {
    if (range === '7d') return addDaysToDate(todayManila, -6);
    if (range === '30d') return addDaysToDate(todayManila, -29);
    return null;
  }, [range, todayManila]);

  const scopedRequests = useMemo(() => {
    if (!cutoffDate) return requests;
    return requests.filter((req) => {
      const key = toManilaDateKey(req.created_at);
      return key !== null && key >= cutoffDate;
    });
  }, [requests, cutoffDate]);

  const scopedSlots = useMemo(() => {
    if (!cutoffDate) return slots;
    return slots.filter((slot) => slot.slot_date >= cutoffDate);
  }, [slots, cutoffDate]);

  const stats = useMemo(() => {
    const statusCounts = {
      pending: 0,
      reviewing: 0,
      ready: 0,
      completed: 0,
      rejected: 0,
    };

    let verifiedRevenue = 0;
    let verifiedPaymentsCount = 0;
    let cashVerified = 0;
    let gcashVerified = 0;
    let submittedProofs = 0;
    let unpaidCount = 0;
    let waivedCount = 0;
    let rejectedProofs = 0;
    let turnaroundTotalMs = 0;
    let turnaroundSamples = 0;
    let deletedAccountRequests = 0;

    const docMap = new Map<
      string,
      { id: string; name: string; count: number; completed: number; revenue: number }
    >();

    for (const req of scopedRequests) {
      statusCounts[req.status] += 1;

      if (req.resident_account_deleted || !req.resident_id) {
        deletedAccountRequests += 1;
      }

      const amount = Number(req.payment_amount || req.document_type?.fee || 0);
      if (req.payment_status === 'verified') {
        verifiedRevenue += amount;
        verifiedPaymentsCount += 1;
        if (req.payment_method === 'gcash') gcashVerified += 1;
        else cashVerified += 1;
      } else if (req.payment_status === 'submitted') {
        submittedProofs += 1;
      } else if (req.payment_status === 'waived') {
        waivedCount += 1;
      } else if (req.payment_status === 'rejected') {
        rejectedProofs += 1;
      } else {
        unpaidCount += 1;
      }

      if (req.status === 'completed' && req.completed_at) {
        const startMs = Date.parse(req.created_at);
        const endMs = Date.parse(req.completed_at);
        if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
          turnaroundTotalMs += endMs - startMs;
          turnaroundSamples += 1;
        }
      }

      const docId = req.document_type_id;
      const docName = req.document_type?.name ?? 'Barangay Document';
      const entry = docMap.get(docId) ?? {
        id: docId,
        name: docName,
        count: 0,
        completed: 0,
        revenue: 0,
      };
      entry.count += 1;
      if (req.status === 'completed') entry.completed += 1;
      if (req.payment_status === 'verified') entry.revenue += amount;
      docMap.set(docId, entry);
    }

    const totalRequests = scopedRequests.length;
    const activeQueueCount = statusCounts.pending + statusCounts.reviewing + statusCounts.ready;
    const completionRatePct =
      totalRequests > 0 ? Math.round((statusCounts.completed / totalRequests) * 100) : 0;
    const avgTurnaroundHours =
      turnaroundSamples > 0 ? turnaroundTotalMs / turnaroundSamples / (1000 * 60 * 60) : null;

    // Daily activity trend (7 days for 7d range, 14 days for 30d/all)
    const chartDays = range === '7d' ? 7 : 14;
    const dailyMap = new Map<string, { submitted: number; completed: number }>();
    const dayKeys: string[] = [];
    for (let i = chartDays - 1; i >= 0; i -= 1) {
      const key = addDaysToDate(todayManila, -i);
      dayKeys.push(key);
      dailyMap.set(key, { submitted: 0, completed: 0 });
    }

    for (const req of requests) {
      const createdKey = toManilaDateKey(req.created_at);
      if (createdKey && dailyMap.has(createdKey)) {
        dailyMap.get(createdKey)!.submitted += 1;
      }
      if (req.status === 'completed') {
        const completedKey = toManilaDateKey(req.completed_at);
        if (completedKey && dailyMap.has(completedKey)) {
          dailyMap.get(completedKey)!.completed += 1;
        }
      }
    }

    const dailyBuckets = dayKeys.map((date) => {
      const counts = dailyMap.get(date)!;
      return {
        date,
        label: formatShortDayLabel(date),
        primary: counts.submitted,
        secondary: counts.completed,
      };
    });

    // Slot utilization by time window
    let totalSlotBooked = 0;
    let totalSlotCapacity = 0;
    const windowMap = new Map<string, { booked: number; capacity: number; slots: number }>();
    for (const slot of scopedSlots) {
      totalSlotBooked += slot.booked_count;
      totalSlotCapacity += slot.max_capacity;
      const win = windowMap.get(slot.time_window) ?? { booked: 0, capacity: 0, slots: 0 };
      win.booked += slot.booked_count;
      win.capacity += slot.max_capacity;
      win.slots += 1;
      windowMap.set(slot.time_window, win);
    }

    const slotUtilizationPct =
      totalSlotCapacity > 0 ? Math.round((totalSlotBooked / totalSlotCapacity) * 100) : 0;

    const windowStats = Array.from(windowMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([window, info]) => ({
        window,
        booked: info.booked,
        capacity: info.capacity,
        slots: info.slots,
        pct: info.capacity > 0 ? Math.round((info.booked / info.capacity) * 100) : 0,
      }));

    const docStats = Array.from(docMap.values()).sort((a, b) => b.count - a.count);

    return {
      totalRequests,
      activeQueueCount,
      statusCounts,
      completionRatePct,
      avgTurnaroundHours,
      verifiedRevenue,
      verifiedPaymentsCount,
      cashVerified,
      gcashVerified,
      submittedProofs,
      unpaidCount,
      waivedCount,
      rejectedProofs,
      deletedAccountRequests,
      dailyBuckets,
      totalSlotBooked,
      totalSlotCapacity,
      slotUtilizationPct,
      windowStats,
      docStats,
    };
  }, [scopedRequests, scopedSlots, requests, range, todayManila]);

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
            void loadAnalytics({ silent: true });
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
              <Text className="text-2xl font-bold text-ink">Barangay Analytics &amp; Statistics</Text>
              <LiveStatusPill lastSyncedAt={lastSyncedAt} />
            </View>
            <Text className="text-sm text-ink-muted">
              Real-time request throughput, revenue collections, and pickup counter utilization.
            </Text>
          </View>
          <View className="flex-row flex-wrap items-center gap-2.5">
            <Button
              label="Audit Trail"
              variant="outline"
              size="sm"
              icon="history"
              onPress={() => router.replace('/(admin)/audit')}
            />
            <Button
              label="Refresh"
              variant="outline"
              size="sm"
              icon="refresh"
              loading={refreshing}
              onPress={() => {
                setRefreshing(true);
                void loadAnalytics({ silent: true });
              }}
            />
          </View>
        </View>

        {/* Date Range Filter */}
        <GlassGroup spacing={8} className="flex-row flex-wrap gap-2">
          {DATE_RANGES.map((item) => {
            const selected = range === item.key;
            if (selected) {
              return (
                <ScalePressable
                  key={item.key}
                  onPress={() => setRange(item.key)}
                  pressedScale={0.96}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className="rounded-full border border-primary bg-primary px-3.5 py-1.5"
                >
                  <Text className="text-xs font-bold text-white">{item.label}</Text>
                </ScalePressable>
              );
            }
            return (
              <ScalePressable
                key={item.key}
                onPress={() => setRange(item.key)}
                pressedScale={0.96}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <GlassSurface intensity="subtle" interactive borderRadius={9999}>
                  <View className="px-3.5 py-1.5">
                    <Text className="text-xs font-semibold text-ink-muted">{item.label}</Text>
                  </View>
                </GlassSurface>
              </ScalePressable>
            );
          })}
        </GlassGroup>

        {errorMessage ? (
          <Banner
            tone="error"
            message={errorMessage}
            actionLabel="Retry"
            onAction={() => void loadAnalytics()}
          />
        ) : null}

        {loading ? (
          <LoadingState message="Calculating barangay statistics..." />
        ) : (
          <>
            {/* Headline KPIs */}
            <GlassGroup spacing={12} className="flex-row flex-wrap gap-3">
              <KpiStatTile
                label="Total Requests"
                value={stats.totalRequests}
                hint={`${stats.activeQueueCount} currently active in queue`}
                icon="assignment"
                tone="primary"
              />
              <KpiStatTile
                label="Completion Rate"
                value={`${stats.completionRatePct}%`}
                hint={`${stats.statusCounts.completed} released · ${stats.statusCounts.rejected} rejected`}
                icon="check-circle-outline"
                tone="success"
              />
              <KpiStatTile
                label="Avg Turnaround"
                value={formatTurnaround(stats.avgTurnaroundHours)}
                hint="Submission to counter release"
                icon="timer"
              />
              <KpiStatTile
                label="Verified Revenue"
                value={formatFee(stats.verifiedRevenue)}
                hint={`${stats.verifiedPaymentsCount} verified payment(s)`}
                icon="payments"
                tone="primary"
              />
              <KpiStatTile
                label="Slot Utilization"
                value={`${stats.slotUtilizationPct}%`}
                hint={`${stats.totalSlotBooked}/${stats.totalSlotCapacity} seats booked`}
                icon="event-available"
                tone={stats.slotUtilizationPct >= 85 ? 'warning' : 'default'}
              />
              <KpiStatTile
                label="Retained Archives"
                value={deletedRecords.length}
                hint={`${stats.deletedAccountRequests} request(s) from deleted accounts`}
                icon="inventory-2"
              />
            </GlassGroup>

            {/* Daily Activity Chart */}
            <Card
              title={range === '7d' ? '7-Day Request Activity' : '14-Day Request Activity'}
              subtitle="Daily resident submissions compared against completed counter releases (Asia/Manila)."
            >
              <DailyBarChart
                buckets={stats.dailyBuckets}
                primaryLabel="Submitted"
                secondaryLabel="Completed"
                primaryColor={colors.primary}
                secondaryColor={colors.success}
              />
            </Card>

            {/* Status & Payment Breakdowns */}
            <View className="gap-6 lg:flex-row">
              <View className="flex-1">
                <Card
                  title="Request Status Breakdown"
                  subtitle="Distribution of requests across workflow stages."
                >
                  <HorizontalBarList
                    total={stats.totalRequests}
                    emptyText="No requests recorded for this period."
                    items={[
                      {
                        key: 'pending',
                        label: 'Pending Intake',
                        value: stats.statusCounts.pending,
                        color: colors.warning,
                      },
                      {
                        key: 'reviewing',
                        label: 'Under Review',
                        value: stats.statusCounts.reviewing,
                        color: colors.info,
                      },
                      {
                        key: 'ready',
                        label: 'Ready for Pickup',
                        value: stats.statusCounts.ready,
                        color: colors.primary,
                      },
                      {
                        key: 'completed',
                        label: 'Completed & Released',
                        value: stats.statusCounts.completed,
                        color: colors.success,
                      },
                      {
                        key: 'rejected',
                        label: 'Rejected / Closed',
                        value: stats.statusCounts.rejected,
                        color: colors.danger,
                      },
                    ]}
                  />
                </Card>
              </View>

              <View className="flex-1">
                <Card
                  title="Payment Channels & Status"
                  subtitle="Breakdown of verified digital GCash, manual Cash, and pending fees."
                >
                  <HorizontalBarList
                    total={stats.totalRequests}
                    emptyText="No payment records for this period."
                    items={[
                      {
                        key: 'gcash_verified',
                        label: 'Verified GCash',
                        value: stats.gcashVerified,
                        color: colors.primary,
                      },
                      {
                        key: 'cash_verified',
                        label: 'Verified Cash (Counter)',
                        value: stats.cashVerified,
                        color: colors.success,
                      },
                      {
                        key: 'submitted',
                        label: 'GCash Proof Pending Check',
                        value: stats.submittedProofs,
                        color: colors.warning,
                      },
                      {
                        key: 'unpaid',
                        label: 'Unpaid / Pay on Pickup',
                        value: stats.unpaidCount,
                        color: colors.inkSubtle,
                      },
                      {
                        key: 'waived',
                        label: 'Free / Fee Waived',
                        value: stats.waivedCount,
                        color: colors.info,
                      },
                      {
                        key: 'rejected_proof',
                        label: 'Rejected Payment Proof',
                        value: stats.rejectedProofs,
                        color: colors.danger,
                      },
                    ]}
                  />
                </Card>
              </View>
            </View>

            {/* Document Popularity & Pickup Window Utilization */}
            <View className="gap-6 lg:flex-row">
              <View className="flex-1">
                <Card
                  title="Document Types by Demand"
                  subtitle="Most requested barangay certificates and verified fee totals."
                >
                  {stats.docStats.length === 0 ? (
                    <EmptyState
                      icon="description"
                      title="No document volume yet"
                      description="Document demand statistics will populate as residents submit requests."
                    />
                  ) : (
                    <HorizontalBarList
                      mode="relative"
                      items={stats.docStats.map((doc) => ({
                        key: doc.id,
                        label: doc.name,
                        value: doc.count,
                        formattedValue: `${doc.count} req`,
                        subtitle: `${doc.completed} released · ${formatFee(doc.revenue)} verified`,
                        color: colors.primary,
                      }))}
                    />
                  )}
                </Card>
              </View>

              <View className="flex-1">
                <Card
                  title="Pickup Window Utilization"
                  subtitle="Aggregated counter load per scheduled time block."
                >
                  {stats.windowStats.length === 0 ? (
                    <EmptyState
                      icon="event-note"
                      title="No pickup windows scheduled"
                      description="Create pickup schedules to track counter slot demand."
                    />
                  ) : (
                    <HorizontalBarList
                      mode="relative"
                      items={stats.windowStats.map((w) => ({
                        key: w.window,
                        label: formatTimeWindow(w.window),
                        value: w.pct,
                        formattedValue: `${w.pct}% (${w.booked}/${w.capacity})`,
                        subtitle: `Across ${w.slots} scheduled ${w.slots === 1 ? 'date' : 'dates'}`,
                        color:
                          w.pct >= 90
                            ? colors.danger
                            : w.pct >= 70
                              ? colors.warning
                              : colors.success,
                      }))}
                    />
                  )}
                </Card>
              </View>
            </View>

            {/* Retained Deleted-Account Records */}
            {deletedRecords.length > 0 ? (
              <Card
                title="Retained Deleted-Account Records"
                subtitle="Non-attachment details preserved when accounts are deleted (all IDs & payment proofs were permanently purged)."
              >
                <View className="gap-2.5">
                  {deletedRecords.slice(0, 10).map((record) => (
                    <View
                      key={record.id}
                      className="flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted px-3.5 py-3"
                    >
                      <View className="min-w-[200px] flex-1 gap-0.5">
                        <View className="flex-row flex-wrap items-center gap-2">
                          <MaterialIcons name="person-off" size={16} color={colors.inkSubtle} />
                          <Text className="text-sm font-bold text-ink">{record.full_name}</Text>
                          <View className="rounded-full bg-surface px-2 py-0.5">
                            <Text className="text-[10px] font-bold uppercase text-ink-subtle">
                              {record.deleted_by === 'app_manager'
                                ? 'Removed by Manager'
                                : 'Self-Deleted'}
                            </Text>
                          </View>
                        </View>
                        <Text className="text-xs text-ink-muted">
                          {[record.contact_number, record.address].filter(Boolean).join(' · ') ||
                            'Details archived'}
                        </Text>
                      </View>
                      <View className="items-end gap-0.5">
                        <Text className="text-xs font-semibold text-ink">
                          {record.retained_requests_count} request(s) kept ·{' '}
                          {record.purged_attachments_count} file(s) purged
                        </Text>
                        <Text className="text-[11px] text-ink-subtle">
                          Deleted {formatDateTime(record.deleted_at)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </Card>
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}
