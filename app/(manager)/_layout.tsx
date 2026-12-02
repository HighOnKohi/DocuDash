import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Redirect, router, Slot, usePathname } from 'expo-router';
import { useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import { Image, Platform, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/Button';
import { FloatingPillNavBar } from '@/components/FloatingPillNavBar';
import { GlassBlurTarget, GlassSurface } from '@/components/GlassSurface';
import { AnimatedScreenTransition, ScalePressable } from '@/components/MotionPrimitives';
import { SettingsButton } from '@/components/SettingsModal';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { ManagerDataProvider } from '@/contexts/ManagerDataContext';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

interface NavItem {
  label: string;
  shortLabel: string;
  icon: MaterialIconName;
  href:
    | '/(manager)'
    | '/(manager)/users'
    | '/(manager)/barangays'
    | '/(manager)/analytics'
    | '/(manager)/audit'
    | '/(manager)/system';
  isActive: (pathname: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Overview',
    shortLabel: 'Home',
    icon: 'admin-panel-settings',
    href: '/(manager)',
    isActive: (pathname) => pathname === '/' || pathname === '/(manager)',
  },
  {
    label: 'User Directory',
    shortLabel: 'Users',
    icon: 'manage-accounts',
    href: '/(manager)/users',
    isActive: (pathname) => pathname.startsWith('/users'),
  },
  {
    label: 'Barangays & Requests',
    shortLabel: 'LGU',
    icon: 'account-balance',
    href: '/(manager)/barangays',
    isActive: (pathname) => pathname.startsWith('/barangays'),
  },
  {
    label: 'Analytics & Stats',
    shortLabel: 'Stats',
    icon: 'bar-chart',
    href: '/(manager)/analytics',
    isActive: (pathname) => pathname.startsWith('/analytics'),
  },
  {
    label: 'Audit Trail',
    shortLabel: 'Audit',
    icon: 'history',
    href: '/(manager)/audit',
    isActive: (pathname) => pathname.startsWith('/audit'),
  },
  {
    label: 'Platform & RA 10173',
    shortLabel: 'System',
    icon: 'tune',
    href: '/(manager)/system',
    isActive: (pathname) => pathname.startsWith('/system'),
  },
];

/**
 * Exclusive App Manager Portal layout for the verified DocuDash App Manager account.
 * Enforces strict RA 10173 privacy isolation on top of root `Stack.Protected`.
 */
export default function ManagerLayout() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { isAuthenticated, isAppManager, isStaff, signOut } = useAuth();
  const { colors, glassEffectsEnabled } = useTheme();
  const portalContentRef = useRef<ComponentRef<typeof View> | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  if (!isAuthenticated || !isAppManager) {
    return (
      <Redirect
        href={
          isAuthenticated ? (isStaff ? '/(admin)' : '/(resident)/(tabs)') : '/(auth)'
        }
      />
    );
  }

  const isDesktop = width >= DESKTOP_BREAKPOINT;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  }

  const content = (
    <ManagerDataProvider>
      <AnimatedScreenTransition routeKey={pathname}>
        <Slot />
      </AnimatedScreenTransition>
    </ManagerDataProvider>
  );

  if (isDesktop) {
    return (
      <View className="flex-1 flex-row bg-surface-muted">
        <GlassSurface
          intensity="regular"
          borderRadius={0}
          style={{
            width: 272,
            borderTopWidth: 0,
            borderBottomWidth: 0,
            borderLeftWidth: 0,
          }}
        >
          <View
            className="flex-1 justify-between px-4 py-6"
            style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20 }}
          >
            <View className="gap-6">
              <View className="gap-2 px-2">
                <BrandMark showTagline={false} />
                <View className="flex-row flex-wrap gap-1.5">
                  <View className="self-start rounded-full border border-primary-200 bg-primary-50 px-2.5 py-0.5">
                    <Text className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      App Manager
                    </Text>
                  </View>
                  <View className="self-start rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 dark:border-emerald-800 dark:bg-emerald-950/60">
                    <Text className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      RA 10173 Safe
                    </Text>
                  </View>
                </View>
              </View>

              <View className="gap-1.5">
                {NAV_ITEMS.map((item) => {
                  const active = item.isActive(pathname);
                  return (
                    <ScalePressable
                      key={item.href}
                      onPress={() => router.replace(item.href)}
                      pressedScale={0.98}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      className={`flex-row items-center gap-3 rounded-full px-4 py-3 ${
                        active ? 'bg-primary' : 'bg-transparent'
                      }`}
                    >
                      <MaterialIcons
                        name={item.icon}
                        size={20}
                        color={active ? '#FFFFFF' : colors.inkMuted}
                      />
                      <Text
                        className={`text-sm ${
                          active ? 'font-bold text-white' : 'font-semibold text-ink-muted'
                        }`}
                      >
                        {item.label}
                      </Text>
                    </ScalePressable>
                  );
                })}
              </View>
            </View>

            <View className="gap-3 border-t border-border pt-4">
              <View className="gap-0.5 px-2">
                <Text className="text-sm font-bold text-ink" numberOfLines={1}>
                  Platform Administrator
                </Text>
                <Text className="text-xs text-ink-muted" numberOfLines={1}>
                  System Control Plane
                </Text>
                <Text className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Privacy-Minimized Scope
                </Text>
              </View>
              <SettingsButton compact fullWidth />
              <Button
                label="Sign Out"
                variant="outline"
                size="sm"
                icon="logout"
                loading={signingOut}
                onPress={() => void handleSignOut()}
                fullWidth
              />
            </View>
          </View>
        </GlassSurface>

        <View className="flex-1 bg-surface-muted">{content}</View>
      </View>
    );
  }

  return (
    <View
      className="flex-1"
      style={{
        backgroundColor:
          Platform.OS !== 'web' && glassEffectsEnabled ? 'transparent' : colors.surfaceMuted,
      }}
    >
      <GlassSurface
        intensity="regular"
        borderRadius={0}
        style={{
          borderTopWidth: 0,
          borderLeftWidth: 0,
          borderRightWidth: 0,
        }}
      >
        <View
          className="px-4 pb-3"
          style={{ paddingTop: insets.top + 12 }}
        >
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2.5">
              <Image
                source={logoSource}
                resizeMode="contain"
                style={{ width: 36, height: 36, borderRadius: 8 }}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <View>
                <Text className="text-base font-bold text-ink">DocuDash App Manager</Text>
                <Text className="text-[11px] font-medium text-ink-subtle" numberOfLines={1}>
                  System Control Plane
                </Text>
              </View>
            </View>

            <View className="flex-row items-center gap-2">
              <SettingsButton compact />
              <ScalePressable
                onPress={() => void handleSignOut()}
                disabled={signingOut}
                pressedScale={0.96}
                accessibilityRole="button"
                accessibilityLabel="Sign out"
              >
                <GlassSurface intensity="subtle" interactive={!signingOut} borderRadius={9999}>
                  <View className="flex-row items-center gap-1 px-3 py-1.5">
                    <MaterialIcons name="logout" size={16} color={colors.inkMuted} />
                    <Text className="text-xs font-semibold text-ink-muted">Sign Out</Text>
                  </View>
                </GlassSurface>
              </ScalePressable>
            </View>
          </View>
        </View>
      </GlassSurface>

      <GlassBlurTarget targetRef={portalContentRef} style={{ flex: 1 }}>
        <View className="flex-1">{content}</View>
      </GlassBlurTarget>

      <FloatingPillNavBar
        maxWidth={540}
        blurTarget={portalContentRef}
        items={NAV_ITEMS.map((item) => ({
          key: item.href,
          label: item.shortLabel,
          icon: item.icon,
          active: item.isActive(pathname),
          onPress: () => router.replace(item.href),
        }))}
      />
    </View>
  );
}
