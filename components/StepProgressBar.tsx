import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Text, View } from 'react-native';

import { GlassSurface } from '@/components/GlassSurface';
import {
  AnimatedProgressFill,
  FadeSlideIn,
  MOTION_DURATION,
  ScalePressable,
} from '@/components/MotionPrimitives';
import { useTheme } from '@/contexts/ThemeContext';

export interface StepProgressItem {
  key: string;
  label: string;
  shortLabel?: string;
}

interface StepProgressBarProps {
  steps: readonly StepProgressItem[];
  currentStep: number;
  highestReachedStep?: number;
  onStepPress?: (index: number) => void;
  compact?: boolean;
}

/**
 * Accessible multi-step progress bar with fluid spring progress fill, percentage indicator,
 * and tactile tappable step pills.
 */
export function StepProgressBar({
  steps,
  currentStep,
  highestReachedStep,
  onStepPress,
  compact = false,
}: StepProgressBarProps) {
  const { colors } = useTheme();
  const totalSteps = Math.max(steps.length, 1);
  const clampedCurrent = Math.min(Math.max(currentStep, 0), totalSteps - 1);
  const maxNavigable = Math.max(clampedCurrent, highestReachedStep ?? clampedCurrent);
  const progressPct = Math.round(((clampedCurrent + 1) / totalSteps) * 100);
  const activeStep = steps[clampedCurrent];

  return (
    <FadeSlideIn duration={MOTION_DURATION.normal} direction="up">
      <GlassSurface intensity="subtle" borderRadius={compact ? 14 : 18}>
        <View className={compact ? 'gap-2.5 p-3.5' : 'gap-3 p-4'}>
          {/* Header: Step counter, active title, and percentage */}
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row flex-wrap items-center gap-2">
              <View className="rounded-full bg-primary-50 px-2.5 py-0.5">
                <Text className="text-xs font-bold text-primary">
                  Step {clampedCurrent + 1} of {totalSteps}
                </Text>
              </View>
              {activeStep ? (
                <Text
                  className={
                    compact ? 'text-sm font-bold text-ink' : 'text-base font-bold text-ink'
                  }
                  numberOfLines={1}
                >
                  {activeStep.label}
                </Text>
              ) : null}
            </View>
            <Text className="text-xs font-bold text-primary">{progressPct}%</Text>
          </View>

          {/* Fluid animated horizontal progress track */}
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{
              min: 0,
              max: totalSteps,
              now: clampedCurrent + 1,
              text: `Step ${clampedCurrent + 1} of ${totalSteps}: ${activeStep?.label ?? ''}`,
            }}
          >
            <AnimatedProgressFill percent={progressPct} color={colors.primary} height={10} mode="spring" />
          </View>

          {/* Tappable tactile step indicators */}
          <View className="flex-row flex-wrap gap-1.5">
            {steps.map((item, index) => {
              const isActive = index === clampedCurrent;
              const isCompleted = index < clampedCurrent;
              const canJump =
                Boolean(onStepPress) && index !== clampedCurrent && index <= maxNavigable;
              const displayLabel = item.shortLabel ?? item.label;

              return (
                <ScalePressable
                  key={item.key}
                  disabled={!canJump}
                  pressedScale={0.95}
                  onPress={() => {
                    if (canJump && onStepPress) {
                      onStepPress(index);
                    }
                  }}
                  accessibilityRole={canJump ? 'button' : 'text'}
                  accessibilityState={{ selected: isActive, disabled: !canJump }}
                  accessibilityLabel={`Step ${index + 1}: ${item.label}${
                    isCompleted ? ', completed' : isActive ? ', current step' : ''
                  }`}
                  className={`flex-row items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                    isActive
                      ? 'border-primary bg-primary'
                      : isCompleted
                        ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/60'
                        : 'border-border bg-surface-muted'
                  }`}
                >
                  <View
                    className={`h-4 w-4 items-center justify-center rounded-full ${
                      isActive
                        ? 'bg-white/25'
                        : isCompleted
                          ? 'bg-emerald-600'
                          : 'bg-border'
                    }`}
                  >
                    {isCompleted ? (
                      <MaterialIcons name="check" size={11} color="#FFFFFF" />
                    ) : (
                      <Text
                        className={`text-[10px] font-bold ${
                          isActive ? 'text-white' : 'text-ink-muted'
                        }`}
                      >
                        {index + 1}
                      </Text>
                    )}
                  </View>
                  <Text
                    className={`text-xs font-semibold ${
                      isActive
                        ? 'text-white'
                        : isCompleted
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : 'text-ink-subtle'
                    }`}
                    numberOfLines={1}
                  >
                    {displayLabel}
                  </Text>
                </ScalePressable>
              );
            })}
          </View>
        </View>
      </GlassSurface>
    </FadeSlideIn>
  );
}
