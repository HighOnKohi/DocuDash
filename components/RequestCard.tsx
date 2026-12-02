import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Text, View } from 'react-native';

import { GlassSurface } from '@/components/GlassSurface';
import {
  FadeSlideIn,
  getStaggerDelay,
  MOTION_DURATION,
  ScalePressable,
} from '@/components/MotionPrimitives';
import {
  formatDateTime,
  formatFee,
  formatSlotDate,
  formatTimeWindow,
  getPaymentStatusLabel,
} from '@/constants/format';
import { useTheme } from '@/contexts/ThemeContext';
import type { RequestWithDetails } from '@/types/database';

import { StatusBadge } from './StatusBadge';

export interface RequestCardProps {
  request: RequestWithDetails;
  onPress: () => void;
  index?: number;
}

export function RequestCard({ request, onPress, index = 0 }: RequestCardProps) {
  const { colors, isDark } = useTheme();
  const documentName = request.document_type?.name ?? 'Barangay Document';
  const feeAmount = request.payment_amount || (request.document_type?.fee ?? 0);
  const feeLabel = formatFee(feeAmount);
  const paymentLabel =
    feeAmount > 0
      ? getPaymentStatusLabel(
          request.payment_status,
          request.payment_method,
          request.payment_timing
        )
      : 'Free';
  const slot = request.pickup_slot;
  const estPickupDate = request.estimated_pickup_date;
  const hasPickupSchedule = Boolean(slot || estPickupDate);
  const pickupSummary = slot
    ? `${formatSlotDate(slot.slot_date)} · ${formatTimeWindow(slot.time_window)}`
    : estPickupDate
      ? `Est. Pickup: ${formatSlotDate(estPickupDate)}`
      : 'Est. pickup date pending';
  const isReady = request.status === 'ready';

  const cardBody = (
    <View className="gap-3 p-4">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1">
          <Text className="text-base font-bold text-ink">{documentName}</Text>
          <Text className="text-xs font-medium text-ink-subtle">
            {feeAmount > 0 ? `${feeLabel} · ${paymentLabel}` : feeLabel} · Submitted{' '}
            {formatDateTime(request.created_at)}
          </Text>
        </View>
        <StatusBadge status={request.status} />
      </View>

      <Text className="text-sm leading-5 text-ink-muted" numberOfLines={2}>
        {request.purpose}
      </Text>

      <View className="flex-row items-center justify-between border-t border-border pt-3">
        <View className="flex-1 flex-row items-center gap-1.5">
          <MaterialIcons
            name={hasPickupSchedule ? 'event-available' : 'schedule'}
            size={16}
            color={hasPickupSchedule ? colors.primary : colors.inkSubtle}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text className="flex-1 text-xs font-medium text-ink-muted" numberOfLines={1}>
            {pickupSummary}
          </Text>
        </View>

        <View className="flex-row items-center gap-0.5">
          <Text className="text-xs font-semibold text-primary">
            {isReady ? 'View QR Pass' : 'Details'}
          </Text>
          <MaterialIcons name="chevron-right" size={18} color={colors.primary} />
        </View>
      </View>
    </View>
  );

  return (
    <FadeSlideIn delay={getStaggerDelay(index)} duration={MOTION_DURATION.enter}>
      <ScalePressable
        onPress={onPress}
        pressedScale={0.985}
        accessibilityRole="button"
        accessibilityLabel={`Open ${documentName} request, status ${request.status}`}
      >
        <GlassSurface
          intensity={isReady ? 'regular' : 'subtle'}
          interactive
          borderRadius={18}
          tintColor={
            isReady
              ? isDark
                ? 'rgba(59, 106, 230, 0.16)'
                : 'rgba(238, 242, 255, 0.84)'
              : undefined
          }
          style={
            isReady
              ? {
                  borderColor: isDark ? 'rgba(96, 165, 250, 0.4)' : 'rgba(1, 34, 127, 0.25)',
                }
              : undefined
          }
        >
          {cardBody}
        </GlassSurface>
      </ScalePressable>
    </FadeSlideIn>
  );
}
