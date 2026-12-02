import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { GlassSurface, useGlassCanvasStyle } from '@/components/GlassSurface';
import {
  FadeSlideIn,
  getStaggerDelay,
  MOTION_DURATION,
  ScalePressable,
} from '@/components/MotionPrimitives';
import { SettingsButton } from '@/components/SettingsModal';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

const DESKTOP_WORKFLOW_STEPS: {
  icon: MaterialIconName;
  title: string;
  description: string;
}[] = [
  {
    icon: 'post-add',
    title: '1. Request Online & Upload Valid IDs',
    description:
      'Choose your barangay certificate, complete requirements with in-page camera capture, and submit.',
  },
  {
    icon: 'event-available',
    title: '2. Automatic Estimated Pickup Date',
    description:
      'See your barangay’s calculated ready date immediately and pay via GCash QR or cash upon claiming.',
  },
  {
    icon: 'qr-code-2',
    title: '3. Instant QR Counter Verification',
    description:
      'Show your digital QR pass at the Barangay Hall counter for fast verification and release.',
  },
];

interface DesktopAuthTopBarProps {
  activeRoute?: 'welcome' | 'login' | 'register' | 'barangay-admin-request';
}

export function DesktopAuthTopBar({ activeRoute }: DesktopAuthTopBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <GlassSurface
      intensity="regular"
      borderRadius={0}
      style={{ borderTopWidth: 0, borderLeftWidth: 0, borderRightWidth: 0 }}
    >
      <View
        className="mx-auto w-full max-w-7xl flex-row items-center justify-between gap-4 px-8 py-3.5"
        style={{ paddingTop: Math.max(insets.top, 14) }}
      >
        <ScalePressable
          onPress={() => router.replace('/(auth)')}
          pressedScale={0.97}
          accessibilityRole="button"
          accessibilityLabel="DocuDash Home"
        >
          <BrandMark showTagline={false} />
        </ScalePressable>

        <View className="flex-row items-center gap-2.5">
          <ScalePressable
            onPress={() => router.push('/(auth)/login')}
            pressedScale={0.96}
            accessibilityRole="button"
            className={`rounded-full px-4 py-2 ${
              activeRoute === 'login' ? 'bg-primary' : 'bg-transparent'
            }`}
          >
            <Text
              className={`text-sm font-semibold ${
                activeRoute === 'login' ? 'text-white' : 'text-ink-muted'
              }`}
            >
              Sign In
            </Text>
          </ScalePressable>

          {activeRoute === 'register' ? (
            <ScalePressable
              onPress={() => router.push('/(auth)/register')}
              pressedScale={0.96}
              accessibilityRole="button"
              className="rounded-full bg-primary px-4 py-2"
            >
              <Text className="text-sm font-semibold text-white">Create Account</Text>
            </ScalePressable>
          ) : (
            <ScalePressable
              onPress={() => router.push('/(auth)/register')}
              pressedScale={0.96}
              accessibilityRole="button"
            >
              <GlassSurface intensity="subtle" interactive borderRadius={9999}>
                <View className="px-4 py-2">
                  <Text className="text-sm font-semibold text-ink">Create Account</Text>
                </View>
              </GlassSurface>
            </ScalePressable>
          )}

          <ScalePressable
            onPress={() => router.push('/(auth)/barangay-admin-request')}
            pressedScale={0.96}
            accessibilityRole="button"
            className="rounded-full px-3.5 py-2"
          >
            <Text className="text-sm font-semibold text-primary">Barangay Official Access</Text>
          </ScalePressable>

          <SettingsButton compact />
        </View>
      </View>
    </GlassSurface>
  );
}

interface DesktopAuthShellProps {
  activeRoute?: 'welcome' | 'login' | 'register';
  headline?: string;
  subtitle?: string;
  rightMaxWidth?: number;
  children: ReactNode;
}

/**
 * Desktop web split-screen layout for Auth routes (`width >= 1024px`).
 * Keeps mobile/app screens untouched while utilizing widescreen real estate.
 */
export function DesktopAuthShell({
  activeRoute,
  headline = 'Barangay documents, without the long queue.',
  subtitle = 'Fast pre-processing, real-time document tracking, and QR counter release built for Philippine barangays.',
  rightMaxWidth = 450,
  children,
}: DesktopAuthShellProps) {
  const { isDark } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const insets = useSafeAreaInsets();

  return (
    <View className="flex-1 bg-surface-muted" style={glassCanvasStyle}>
      <DesktopAuthTopBar activeRoute={activeRoute} />

      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingHorizontal: 32,
          paddingVertical: 32,
          paddingBottom: insets.bottom + 36,
        }}
      >
        <View className="mx-auto w-full max-w-6xl flex-row items-center gap-10">
          {/* Left Showcase Panel */}
          <View
            className="flex-1 justify-between rounded-3xl p-8 shadow-xl"
            style={{
              backgroundColor: isDark ? '#0B1B54' : '#01227F',
              minHeight: 540,
            }}
          >
            <View className="gap-5">
              <View className="self-start rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5">
                <Text className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Digital Barangay Services
                </Text>
              </View>

              <View className="gap-2.5">
                <Text className="text-4xl font-extrabold leading-tight tracking-tight text-white">
                  {headline}
                </Text>
                <Text className="max-w-lg text-base leading-6 text-white/80">{subtitle}</Text>
              </View>

              <View className="gap-3 pt-2">
                {DESKTOP_WORKFLOW_STEPS.map((step, idx) => (
                  <FadeSlideIn
                    key={step.title}
                    delay={60 + getStaggerDelay(idx)}
                    duration={MOTION_DURATION.enter}
                  >
                    <View className="flex-row items-start gap-3.5 rounded-2xl border border-white/15 bg-white/10 p-4">
                      <View className="h-10 w-10 items-center justify-center rounded-xl bg-amber-400/20">
                        <MaterialIcons name={step.icon} size={22} color="#FBC128" />
                      </View>
                      <View className="flex-1 gap-0.5">
                        <Text className="text-sm font-bold text-white">{step.title}</Text>
                        <Text className="text-xs leading-5 text-white/75">
                          {step.description}
                        </Text>
                      </View>
                    </View>
                  </FadeSlideIn>
                ))}
              </View>
            </View>

            <View className="mt-6 flex-row items-center gap-2.5 border-t border-white/15 pt-4">
              <MaterialIcons name="verified-user" size={18} color="#4ADE80" />
              <Text className="flex-1 text-xs font-medium text-white/85">
                Protected under RA 10173 (Data Privacy Act). Uploaded IDs are kept in private storage
                and automatically purged 30 days after completion or rejection.
              </Text>
            </View>
          </View>

          {/* Right Frosted Form / Portal Column */}
          <View style={{ width: rightMaxWidth }}>
            <FadeSlideIn delay={70} duration={MOTION_DURATION.enter}>
              <GlassSurface intensity="prominent" borderRadius={24} style={{ padding: 28 }}>
                {children}
              </GlassSurface>
            </FadeSlideIn>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
