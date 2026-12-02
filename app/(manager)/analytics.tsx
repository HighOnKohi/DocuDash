import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useMemo } from 'react';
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
import { FadeSlideIn, MOTION_DURATION } from '@/components/MotionPrimitives';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import { addDaysToDate, formatFee } from '@/constants/format';
import { useManagerData } from '@/contexts/ManagerDataContext';
import { useTheme } from '@/contexts/ThemeContext';
import { getTodayManilaDate } from '@/services/scheduleService';

function formatShortDayLabel(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

export default function ManagerAnalyticsScreen() {
  const { colors, isDark } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const { data, loading, refreshing, error, lastSyncedAt, refresh } = useManagerData();

  const derived = useMemo(() => {
    if (!data) return null;

    const rc = data.metrics.requestCounts;
    const analytics = data.analytics;
    const emailConfirmedUsers =
      analytics?.emailConfirmedUsers ?? data.users.filter((u) => u.emailConfirmed).length;
    const emailConfirmPct =
      data.metrics.totalUsers > 0
        ? Math.round((emailConfirmedUsers / data.metrics.totalUsers) * 100)
        : 0;

    const completionRatePct =
      analytics?.completionRatePct ??
      (rc.total > 0 ? Math.round((rc.completed / rc.total) * 100) : 0);
    const rejectionRatePct =
      analytics?.rejectionRatePct ??
      (rc.total > 0 ? Math.round((rc.rejected / rc.total) * 100) : 0);

    const adminReqs = analytics?.adminRequestsByStatus ?? {
      pending: data.adminRequests.filter((r) => r.status === 'pending').length,
      approved: data.adminRequests.filter((r) => r.status === 'approved').length,
      rejected: data.adminRequests.filter((r) => r.status === 'rejected').length,
    };

    const today = getTodayManilaDate();
    const dailyTrend =
      analytics?.dailyTrend14d ??
      Array.from({ length: 14 }, (_, idx) => {
        const date = addDaysToDate(today, -(13 - idx));
        const registrations = data.users.filter((u) => u.createdAt.slice(0, 10) === date).length;
        return { date, requests: 0, registrations };
      });

    return {
      emailConfirmedUsers,
      emailConfirmPct,
      completionRatePct,
      rejectionRatePct,
      deletedAccountsCount: analytics?.deletedAccountsCount ?? 0,
      verifiedRevenueTotal: analytics?.verifiedRevenueTotal ?? 0,
      paymentMethods: analytics?.paymentMethods ?? { cash: 0, gcash: 0 },
      paymentStatuses: analytics?.paymentStatuses ?? {
        unpaid: 0,
        submitted: 0,
        verified: 0,
        rejected: 0,
        waived: 0,
      },
      adminReqs,
      dailyBuckets: dailyTrend.map((b) => ({
        date: b.date,
        label: formatShortDayLabel(b.date),
        primary: b.requests,
        secondary: b.registrations,
      })),
      documentTypeStats: analytics?.documentTypeStats ?? [],
      topBarangays: analytics?.topBarangays ?? [],
    };
  }, [data]);

  if (loading && !data) {
    return (
      <View className="flex-1 p-6">
        <LoadingState message="Loading platform analytics..." />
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
            <Text className="text-2xl font-extrabold text-ink">
              Platform Analytics &amp; Statistics
            </Text>
            <LiveStatusPill lastSyncedAt={lastSyncedAt} />
          </View>
          <Text className="text-sm text-ink-muted">
            Live, privacy-minimized adoption, fulfillment, and LGU performance metrics.
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <Button
            label="Audit Trail"
            variant="outline"
            size="sm"
            icon="history"
            onPress={() => router.replace('/(manager)/audit')}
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
          title="Unable to sync platform analytics"
          message={error}
          actionLabel="Retry"
          onAction={() => void refresh()}
        />
      ) : null}

      <FadeSlideIn duration={MOTION_DURATION.enter}>
        <GlassSurface
          intensity="subtle"
          borderRadius={16}
          tintColor={isDark ? 'rgba(6, 78, 59, 0.3)' : 'rgba(236, 253, 245, 0.84)'}
          style={{
            borderColor: isDark ? 'rgba(52, 211, 153, 0.34)' : 'rgba(167, 243, 208, 0.9)',
          }}
        >
          <View className="flex-row items-center gap-2.5 px-4 py-3">
            <MaterialIcons name="shield" size={18} color={colors.success} />
            <Text className="flex-1 text-xs leading-5 text-emerald-900 dark:text-emerald-200">
              RA 10173 Aggregate Telemetry: All statistics below are computed from de-identified
              system counts and totals without exposing resident personal data.
            </Text>
          </View>
        </GlassSurface>
      </FadeSlideIn>

      {data && derived ? (
        <>
          {/* Headline KPIs */}
          <GlassGroup spacing={12} className="flex-row flex-wrap gap-3">
            <KpiStatTile
              index={0}
              label="Active Accounts"
              value={data.metrics.totalUsers}
              hint={`${derived.emailConfirmPct}% email verified · ${derived.deletedAccountsCount} deleted retained`}
              icon="people"
              tone="primary"
            />
            <KpiStatTile
              index={1}
              label="Active Barangays"
              value={`${data.metrics.activeBarangays}/${data.metrics.totalBarangays}`}
              hint={`${derived.adminReqs.pending} pending onboarding request(s)`}
              icon="account-balance"
              tone="success"
            />
            <KpiStatTile
              index={2}
              label="Document Volume"
              value={data.metrics.requestCounts.total}
              hint={`${derived.completionRatePct}% completed · ${derived.rejectionRatePct}% rejected`}
              icon="assignment"
            />
            <KpiStatTile
              index={3}
              label="Verified Fee Volume"
              value={formatFee(derived.verifiedRevenueTotal)}
              hint={`${derived.paymentStatuses.verified} verified · ${derived.paymentStatuses.submitted} pending check`}
              icon="payments"
              tone="primary"
            />
          </GlassGroup>

          {/* 14-day Trend Chart */}
          <Card
            title="14-Day Platform Growth &amp; Demand"
            subtitle="Daily document requests filed vs. new user accounts registered (Asia/Manila)."
          >
            <DailyBarChart
              buckets={derived.dailyBuckets}
              primaryLabel="Requests"
              secondaryLabel="New Accounts"
              primaryColor={colors.primary}
              secondaryColor={colors.accent}
            />
          </Card>

          {/* Pipeline + Payment Mix */}
          <View className="gap-4 lg:flex-row">
            <View className="flex-1">
              <Card
                title="Request Lifecycle Pipeline"
                subtitle="System-wide status breakdown across all participating barangays."
              >
                <HorizontalBarList
                  total={data.metrics.requestCounts.total}
                  emptyText="No document requests filed yet."
                  items={[
                    {
                      key: 'pending',
                      label: 'Pending Intake',
                      value: data.metrics.requestCounts.pending,
                      color: colors.warning,
                    },
                    {
                      key: 'reviewing',
                      label: 'Under Review',
                      value: data.metrics.requestCounts.reviewing,
                      color: colors.info,
                    },
                    {
                      key: 'ready',
                      label: 'Ready for Pickup',
                      value: data.metrics.requestCounts.ready,
                      color: colors.primary,
                    },
                    {
                      key: 'completed',
                      label: 'Completed & Released',
                      value: data.metrics.requestCounts.completed,
                      color: colors.success,
                    },
                    {
                      key: 'rejected',
                      label: 'Rejected / Closed',
                      value: data.metrics.requestCounts.rejected,
                      color: colors.danger,
                    },
                  ]}
                />
              </Card>
            </View>

            <View className="flex-1">
              <Card
                title="Payment Channels &amp; Verification"
                subtitle="Aggregate Cash vs. GCash adoption and payment settlement states."
              >
                <View className="gap-4">
                  <HorizontalBarList
                    total={derived.paymentMethods.cash + derived.paymentMethods.gcash}
                    emptyText="No payment method statistics yet."
                    items={[
                      {
                        key: 'gcash',
                        label: 'GCash Digital Payment',
                        value: derived.paymentMethods.gcash,
                        color: colors.primary,
                      },
                      {
                        key: 'cash',
                        label: 'Cash on Counter Pickup',
                        value: derived.paymentMethods.cash,
                        color: colors.success,
                      },
                    ]}
                  />

                  <View className="flex-row flex-wrap gap-2 border-t border-border pt-3">
                    {(
                      [
                        ['Verified', derived.paymentStatuses.verified],
                        ['Pending Check', derived.paymentStatuses.submitted],
                        ['Unpaid', derived.paymentStatuses.unpaid],
                        ['Free / Waived', derived.paymentStatuses.waived],
                        ['Rejected Proof', derived.paymentStatuses.rejected],
                      ] as const
                    ).map(([label, count]) => (
                      <View
                        key={label}
                        className="min-w-[96px] flex-1 rounded-xl border border-border bg-surface-muted px-3 py-2"
                      >
                        <Text className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                          {label}
                        </Text>
                        <Text className="mt-0.5 text-base font-extrabold text-ink">{count}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </Card>
            </View>
          </View>

          {/* Document Types + Top Barangays */}
          <View className="gap-4 lg:flex-row">
            <View className="flex-1">
              <Card
                title="Document Catalogue Demand"
                subtitle="Request volume and verified fee collections by certificate type."
              >
                {derived.documentTypeStats.length === 0 ? (
                  <EmptyState
                    icon="description"
                    title="No document demand data"
                    description="Certificate statistics will populate once requests are recorded."
                  />
                ) : (
                  <HorizontalBarList
                    mode="relative"
                    items={derived.documentTypeStats.map((doc) => ({
                      key: doc.id,
                      label: doc.name,
                      value: doc.count,
                      formattedValue: `${doc.count} req`,
                      subtitle: `${doc.completedCount} completed · ${formatFee(doc.verifiedRevenue)} verified`,
                      color: colors.primary,
                    }))}
                  />
                )}
              </Card>
            </View>

            <View className="flex-1">
              <Card
                title="Most Active Barangays"
                subtitle="Top LGU offices ranked by document requests and registered residents."
              >
                {derived.topBarangays.length === 0 ? (
                  <EmptyState
                    icon="account-balance"
                    title="No barangays registered yet"
                    description="Approved barangay offices will appear in this leaderboard."
                  />
                ) : (
                  <HorizontalBarList
                    mode="relative"
                    items={derived.topBarangays.map((b) => ({
                      key: b.id,
                      label: b.name,
                      value: b.requestCount || b.userCount,
                      formattedValue: `${b.requestCount} req`,
                      subtitle: `${b.cityMunicipality} · ${b.userCount} user(s) · ${b.completedCount} released`,
                      color: b.isActive ? colors.success : colors.inkSubtle,
                    }))}
                  />
                )}
              </Card>
            </View>
          </View>

          {/* Account Roles & Admin Onboarding Funnel */}
          <View className="gap-4 lg:flex-row">
            <View className="flex-1">
              <Card
                title="Account Role Distribution"
                subtitle="Active accounts by role plus archived deleted-account records."
              >
                <HorizontalBarList
                  total={data.metrics.totalUsers}
                  items={[
                    {
                      key: 'resident',
                      label: 'Residents',
                      value: data.metrics.residentCount,
                      color: colors.primary,
                    },
                    {
                      key: 'staff',
                      label: 'Barangay Staff',
                      value: data.metrics.staffCount,
                      color: colors.info,
                    },
                    {
                      key: 'admin',
                      label: 'Barangay Admins',
                      value: data.metrics.adminCount,
                      color: colors.accent,
                    },
                  ]}
                />
              </Card>
            </View>

            <View className="flex-1">
              <Card
                title="Admin Onboarding Funnel"
                subtitle="Status of submitted Barangay Admin onboarding applications."
              >
                <HorizontalBarList
                  total={
                    derived.adminReqs.pending +
                    derived.adminReqs.approved +
                    derived.adminReqs.rejected
                  }
                  emptyText="No barangay admin applications received yet."
                  items={[
                    {
                      key: 'pending',
                      label: 'Pending Review',
                      value: derived.adminReqs.pending,
                      color: colors.warning,
                    },
                    {
                      key: 'approved',
                      label: 'Approved & Onboarded',
                      value: derived.adminReqs.approved,
                      color: colors.success,
                    },
                    {
                      key: 'rejected',
                      label: 'Declined',
                      value: derived.adminReqs.rejected,
                      color: colors.danger,
                    },
                  ]}
                />
              </Card>
            </View>
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}
