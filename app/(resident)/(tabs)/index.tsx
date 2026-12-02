import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/Button';
import { FLOATING_NAV_CLEARANCE } from '@/components/FloatingPillNavBar';
import { GlassGroup, GlassSurface, useGlassCanvasStyle } from '@/components/GlassSurface';
import {
  FadeSlideIn,
  getStaggerDelay,
  MOTION_DURATION,
  ScalePressable,
} from '@/components/MotionPrimitives';
import { NotificationBellButton } from '@/components/NotificationInboxModal';
import { RequestCard } from '@/components/RequestCard';
import { SettingsButton } from '@/components/SettingsModal';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { getBarangayById, openBarangayHallInMaps } from '@/services/barangayService';
import { listResidentRequests, subscribeToResidentRequests } from '@/services/requestService';
import { toServiceError } from '@/services/supabase';
import type { Barangay, RequestWithDetails } from '@/types/database';

type FilterKey = 'all' | 'active' | 'ready' | 'past';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'In Progress' },
  { key: 'ready', label: 'Ready' },
  { key: 'past', label: 'Completed / Past' },
];

export default function ResidentDashboardScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const isWideGrid = width >= 1280;
  const { user, profile } = useAuth();
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const userId = user?.id ?? null;

  const [requests, setRequests] = useState<RequestWithDetails[]>([]);
  const [barangay, setBarangay] = useState<Barangay | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadRequests = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!userId) return;
      if (!options.silent) setLoading(true);
      setErrorMessage(null);

      try {
        const rows = await listResidentRequests(userId);
        setRequests(rows);
      } catch (error) {
        setErrorMessage(toServiceError(error, 'Unable to load your document requests.').message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId]
  );

  useFocusEffect(
    useCallback(() => {
      void loadRequests({ silent: requests.length > 0 });
    }, [loadRequests, requests.length])
  );

  useEffect(() => {
    if (!userId) return;
    const unsubscribe = subscribeToResidentRequests(userId, () => {
      void loadRequests({ silent: true });
    });
    return unsubscribe;
  }, [userId, loadRequests]);

  const barangayId = profile?.barangay_id ?? null;
  useEffect(() => {
    if (!barangayId) return;
    let active = true;
    void getBarangayById(barangayId)
      .then((row) => {
        if (active) setBarangay(row);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [barangayId]);

  const counts = useMemo(() => {
    let active = 0;
    let ready = 0;
    let completed = 0;
    for (const item of requests) {
      if (item.status === 'pending' || item.status === 'reviewing') active += 1;
      if (item.status === 'ready') ready += 1;
      if (item.status === 'completed') completed += 1;
    }
    return { active, ready, completed };
  }, [requests]);

  const readyRequest = useMemo(
    () => requests.find((item) => item.status === 'ready') ?? null,
    [requests]
  );

  const filteredRequests = useMemo(() => {
    switch (filter) {
      case 'active':
        return requests.filter((r) => r.status === 'pending' || r.status === 'reviewing');
      case 'ready':
        return requests.filter((r) => r.status === 'ready');
      case 'past':
        return requests.filter((r) => r.status === 'completed' || r.status === 'rejected');
      default:
        return requests;
    }
  }, [requests, filter]);

  const firstName = profile?.full_name.trim().split(/\s+/)[0] || 'Resident';

  const barangayCard =
    barangay || profile?.barangay_name ? (
      <GlassSurface intensity="subtle" borderRadius={16}>
        <View className="flex-row items-center justify-between gap-3 p-4">
          <View className="flex-1 flex-row items-center gap-3">
            <View className="h-10 w-10 items-center justify-center rounded-lg bg-primary-50">
              <MaterialIcons name="location-city" size={20} color={colors.primary} />
            </View>
            <View className="flex-1">
              <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                Your Barangay
              </Text>
              <Text className="text-sm font-bold text-ink" numberOfLines={1}>
                {barangay?.name ?? profile?.barangay_name}
                {barangay?.city_municipality || profile?.city_municipality
                  ? `, ${barangay?.city_municipality ?? profile?.city_municipality}`
                  : ''}
              </Text>
            </View>
          </View>
          <Button
            label="Locate Hall"
            size="sm"
            variant="outline"
            icon="map"
            onPress={() =>
              void openBarangayHallInMaps(
                barangay ?? {
                  name: profile?.barangay_name,
                  city_municipality: profile?.city_municipality,
                  province: profile?.province,
                }
              )
            }
          />
        </View>
      </GlassSurface>
    ) : (
      <GlassSurface intensity="subtle" borderRadius={16}>
        <View className="flex-row items-center justify-between gap-3 p-4">
          <View className="flex-1">
            <Text className="text-sm font-bold text-ink">No barangay assigned yet</Text>
            <Text className="text-xs text-ink-muted">
              Set your Philippine barangay in Profile to view hall directions &amp; GCash QR.
            </Text>
          </View>
          <Button
            label="Set Barangay"
            size="sm"
            variant="outline"
            onPress={() => router.push('/(resident)/(tabs)/profile')}
          />
        </View>
      </GlassSurface>
    );

  const readyBannerCard = readyRequest ? (
    <FadeSlideIn delay={getStaggerDelay(1)} duration={MOTION_DURATION.enter}>
      <ScalePressable
        onPress={() =>
          router.push({
            pathname: '/(resident)/request/[id]',
            params: { id: readyRequest.id },
          })
        }
        pressedScale={0.985}
        accessibilityRole="button"
        className="flex-row items-center gap-3.5 rounded-2xl border border-primary-200 bg-primary p-4"
      >
        <View className="h-11 w-11 items-center justify-center rounded-lg bg-primary-800">
          <MaterialIcons name="qr-code-2" size={24} color={colors.accent} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-sm font-bold text-white">
            {readyRequest.document_type?.name ?? 'Document'} is ready for pickup
          </Text>
          <Text className="text-xs text-primary-100">
            Tap to open your QR pickup pass for the barangay counter.
          </Text>
        </View>
        <MaterialIcons name="chevron-right" size={22} color="#FFFFFF" />
      </ScalePressable>
    </FadeSlideIn>
  ) : null;

  const filterBar = (
    <GlassGroup spacing={8} className="flex-row flex-wrap gap-2">
      {FILTERS.map((item) => {
        const selected = filter === item.key;
        if (selected) {
          return (
            <ScalePressable
              key={item.key}
              onPress={() => setFilter(item.key)}
              pressedScale={0.95}
              containerStyle={{ alignSelf: 'flex-start' }}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              className="rounded-full border border-primary bg-primary px-3.5 py-1.5"
            >
              <Text className="text-xs font-semibold text-white">{item.label}</Text>
            </ScalePressable>
          );
        }
        return (
          <ScalePressable
            key={item.key}
            onPress={() => setFilter(item.key)}
            pressedScale={0.95}
            containerStyle={{ alignSelf: 'flex-start' }}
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
  );

  const requestsListContent = loading ? (
    <LoadingState message="Loading your document requests..." />
  ) : filteredRequests.length === 0 ? (
    <EmptyState
      icon="description"
      title={
        requests.length === 0 ? 'No document requests yet' : 'No requests match this filter'
      }
      description={
        requests.length === 0
          ? 'Submit your first Barangay Clearance, Indigency, Residency, or Business Clearance online.'
          : 'Try switching filters to view your other requests.'
      }
      actionLabel={requests.length === 0 ? 'Start a Request' : 'Show All Requests'}
      onAction={() => {
        if (requests.length === 0) {
          router.push('/(resident)/(tabs)/request-new');
        } else {
          setFilter('all');
        }
      }}
    />
  ) : isWideGrid ? (
    <View className="flex-row flex-wrap gap-3.5">
      {filteredRequests.map((item, idx) => (
        <View key={item.id} style={{ width: '48.8%' }}>
          <RequestCard
            request={item}
            index={idx}
            onPress={() =>
              router.push({
                pathname: '/(resident)/request/[id]',
                params: { id: item.id },
              })
            }
          />
        </View>
      ))}
    </View>
  ) : (
    <View className="gap-3">
      {filteredRequests.map((item, idx) => (
        <RequestCard
          key={item.id}
          request={item}
          index={idx}
          onPress={() =>
            router.push({
              pathname: '/(resident)/request/[id]',
              params: { id: item.id },
            })
          }
        />
      ))}
    </View>
  );

  return (
    <ScrollView
      className="flex-1 bg-surface-muted"
      style={glassCanvasStyle}
      contentContainerStyle={{
        paddingTop: isDesktop ? 28 : insets.top + 20,
        paddingBottom: isDesktop ? 44 : insets.bottom + FLOATING_NAV_CLEARANCE,
        paddingHorizontal: isDesktop ? 28 : 20,
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadRequests({ silent: true });
          }}
          tintColor={colors.primary}
        />
      }
    >
      <View className={`mx-auto w-full gap-6 ${isDesktop ? 'max-w-6xl' : 'max-w-3xl'}`}>
        {/* Header */}
        <View className="flex-row flex-wrap items-center justify-between gap-4">
          <View className="gap-1">
            {!isDesktop ? <BrandMark showTagline={false} /> : null}
            {isDesktop ? (
              <>
                <Text className="text-2xl font-extrabold tracking-tight text-ink">
                  Welcome back, {firstName}
                </Text>
                <Text className="text-sm text-ink-muted">
                  Track your barangay document requests and counter pickup schedules.
                </Text>
              </>
            ) : (
              <Text className="text-sm text-ink-muted">
                Welcome back, <Text className="font-semibold text-ink">{firstName}</Text>
              </Text>
            )}
          </View>
          <View className="flex-row items-center gap-2">
            {!isDesktop ? <NotificationBellButton /> : null}
            {!isDesktop ? <SettingsButton compact /> : null}
            <Button
              label="New Request"
              icon="post-add"
              size="sm"
              onPress={() => router.push('/(resident)/(tabs)/request-new')}
            />
          </View>
        </View>

        {isDesktop ? (
          <View className="flex-row items-start gap-6">
            {/* Desktop Left Main Workspace */}
            <View className="flex-1 gap-5">
              {readyBannerCard}
              <View className="flex-row flex-wrap items-center justify-between gap-3">
                <Text className="text-base font-bold text-ink">Your Document Requests</Text>
                {filterBar}
              </View>
              {errorMessage ? (
                <Banner
                  tone="error"
                  message={errorMessage}
                  actionLabel="Retry"
                  onAction={() => void loadRequests()}
                />
              ) : null}
              {requestsListContent}
            </View>

            {/* Desktop Right Overview Rail */}
            <View className="gap-4" style={{ width: 336 }}>
              <FadeSlideIn delay={getStaggerDelay(0)} duration={MOTION_DURATION.enter}>
                <GlassSurface intensity="regular" borderRadius={16} style={{ padding: 16 }}>
                  <View className="gap-3">
                    <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                      Request Overview
                    </Text>
                    <GlassGroup spacing={10} className="flex-row gap-2.5">
                      <GlassSurface intensity="subtle" borderRadius={12} style={{ flex: 1 }}>
                        <View className="p-3">
                          <Text className="text-[11px] font-medium text-ink-subtle">In Progress</Text>
                          <Text className="mt-1 text-2xl font-extrabold text-ink">
                            {counts.active}
                          </Text>
                        </View>
                      </GlassSurface>
                      <GlassSurface
                        intensity="subtle"
                        borderRadius={12}
                        style={{ flex: 1, borderColor: colors.primary + '38' }}
                      >
                        <View className="p-3">
                          <Text className="text-[11px] font-medium text-primary">Ready</Text>
                          <Text className="mt-1 text-2xl font-extrabold text-primary">
                            {counts.ready}
                          </Text>
                        </View>
                      </GlassSurface>
                      <GlassSurface intensity="subtle" borderRadius={12} style={{ flex: 1 }}>
                        <View className="p-3">
                          <Text className="text-[11px] font-medium text-ink-subtle">Completed</Text>
                          <Text className="mt-1 text-2xl font-extrabold text-ink">
                            {counts.completed}
                          </Text>
                        </View>
                      </GlassSurface>
                    </GlassGroup>
                  </View>
                </GlassSurface>
              </FadeSlideIn>

              <FadeSlideIn delay={getStaggerDelay(1)} duration={MOTION_DURATION.enter}>
                {barangayCard}
              </FadeSlideIn>

              <FadeSlideIn delay={getStaggerDelay(2)} duration={MOTION_DURATION.enter}>
                <GlassSurface intensity="regular" borderRadius={16}>
                  <View className="gap-3 p-4">
                    <View className="flex-row items-center gap-2.5">
                      <View className="h-9 w-9 items-center justify-center rounded-lg bg-primary-50">
                        <MaterialIcons name="post-add" size={20} color={colors.primary} />
                      </View>
                      <View className="flex-1">
                        <Text className="text-sm font-bold text-ink">Need a Barangay Document?</Text>
                        <Text className="text-xs text-ink-muted">
                          Clearance, Indigency, Residency, or Business Permit.
                        </Text>
                      </View>
                    </View>
                    <Button
                      label="Start New Request"
                      variant="outline"
                      size="sm"
                      icon="arrow-forward"
                      onPress={() => router.push('/(resident)/(tabs)/request-new')}
                      fullWidth
                    />
                  </View>
                </GlassSurface>
              </FadeSlideIn>
            </View>
          </View>
        ) : (
          <>
            <FadeSlideIn delay={getStaggerDelay(0)} duration={MOTION_DURATION.enter}>
              {barangayCard}
            </FadeSlideIn>
            {readyBannerCard}

            {/* Summary metrics */}
            <GlassGroup spacing={10} className="flex-row gap-3">
              <FadeSlideIn
                delay={getStaggerDelay(1)}
                duration={MOTION_DURATION.enter}
                style={{ flex: 1 }}
              >
                <GlassSurface intensity="subtle" borderRadius={14} style={{ flex: 1 }}>
                  <View className="p-3.5">
                    <Text className="text-xs font-medium text-ink-subtle">In Progress</Text>
                    <Text className="mt-1 text-2xl font-bold text-ink">{counts.active}</Text>
                  </View>
                </GlassSurface>
              </FadeSlideIn>
              <FadeSlideIn
                delay={getStaggerDelay(2)}
                duration={MOTION_DURATION.enter}
                style={{ flex: 1 }}
              >
                <GlassSurface
                  intensity="subtle"
                  borderRadius={14}
                  style={{ flex: 1, borderColor: colors.primary + '38' }}
                >
                  <View className="p-3.5">
                    <Text className="text-xs font-medium text-ink-subtle">Ready</Text>
                    <Text className="mt-1 text-2xl font-bold text-primary">{counts.ready}</Text>
                  </View>
                </GlassSurface>
              </FadeSlideIn>
              <FadeSlideIn
                delay={getStaggerDelay(3)}
                duration={MOTION_DURATION.enter}
                style={{ flex: 1 }}
              >
                <GlassSurface intensity="subtle" borderRadius={14} style={{ flex: 1 }}>
                  <View className="p-3.5">
                    <Text className="text-xs font-medium text-ink-subtle">Completed</Text>
                    <Text className="mt-1 text-2xl font-bold text-ink">{counts.completed}</Text>
                  </View>
                </GlassSurface>
              </FadeSlideIn>
            </GlassGroup>

            {filterBar}

            {/* Error banner */}
            {errorMessage ? (
              <Banner
                tone="error"
                message={errorMessage}
                actionLabel="Retry"
                onAction={() => void loadRequests()}
              />
            ) : null}

            {/* Request list */}
            {requestsListContent}
          </>
        )}
      </View>
    </ScrollView>
  );
}
