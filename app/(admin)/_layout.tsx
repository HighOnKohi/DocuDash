import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Redirect, router, Slot, usePathname } from 'expo-router';
import { useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import { Image, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/Button';
import { ChangePasswordModal } from '@/components/ChangePasswordModal';
import { FloatingPillNavBar } from '@/components/FloatingPillNavBar';
import { GlassBlurTarget, GlassSurface } from '@/components/GlassSurface';
import { AnimatedScreenTransition, ScalePressable } from '@/components/MotionPrimitives';
import { SettingsButton } from '@/components/SettingsModal';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

interface NavItem {
  label: string;
  shortLabel: string;
  icon: MaterialIconName;
  href:
    | '/(admin)'
    | '/(admin)/documents'
    | '/(admin)/forms'
    | '/(admin)/scanner'
    | '/(admin)/analytics'
    | '/(admin)/audit'
    | '/(admin)/barangay';
  showInMobileBar?: boolean;
  isActive: (pathname: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Queue Overview',
    shortLabel: 'Queue',
    icon: 'inbox',
    href: '/(admin)',
    showInMobileBar: true,
    isActive: (pathname) =>
      pathname === '/' || pathname === '/(admin)' || pathname.startsWith('/requests/'),
  },
  {
    label: 'Document Settings',
    shortLabel: 'Docs',
    icon: 'description',
    href: '/(admin)/documents',
    showInMobileBar: true,
    isActive: (pathname) => pathname.startsWith('/documents'),
  },
  {
    label: 'Custom Forms',
    shortLabel: 'Forms',
    icon: 'dynamic-form',
    href: '/(admin)/forms',
    showInMobileBar: false,
    isActive: (pathname) => pathname.startsWith('/forms'),
  },
  {
    label: 'QR Pickup Scanner',
    shortLabel: 'Scan',
    icon: 'qr-code-scanner',
    href: '/(admin)/scanner',
    showInMobileBar: true,
    isActive: (pathname) => pathname.startsWith('/scanner'),
  },
  {
    label: 'Analytics & Stats',
    shortLabel: 'Stats',
    icon: 'bar-chart',
    href: '/(admin)/analytics',
    showInMobileBar: true,
    isActive: (pathname) => pathname.startsWith('/analytics'),
  },
  {
    label: 'Audit Trail',
    shortLabel: 'Audit',
    icon: 'history',
    href: '/(admin)/audit',
    showInMobileBar: true,
    isActive: (pathname) => pathname.startsWith('/audit'),
  },
  {
    label: 'Barangay Office',
    shortLabel: 'Office',
    icon: 'account-balance',
    href: '/(admin)/barangay',
    showInMobileBar: true,
    isActive: (pathname) => pathname.startsWith('/barangay'),
  },
];

const MOBILE_NAV_ITEMS = NAV_ITEMS.filter((item) => item.showInMobileBar !== false);

/**
 * Barangay Admin Web Portal layout.
 *
 * Enforces staff/admin access (defense in depth on top of root `Stack.Protected`),
 * renders a persistent desktop sidebar on viewports >= 1024px, and adapts to a
 * compact top navigation bar on smaller screens.
 */
export default function AdminLayout() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { isAuthenticated, isAppManager, isStaff, profile, user, signOut } = useAuth();
  const { colors, glassEffectsEnabled } = useTheme();
  const portalContentRef = useRef<ComponentRef<typeof View> | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [tempBannerDismissed, setTempBannerDismissed] = useState(false);

  if (!isAuthenticated || !isStaff || isAppManager) {
    return (
      <Redirect
        href={isAppManager ? '/(manager)' : isAuthenticated ? '/(resident)/(tabs)' : '/(auth)'}
      />
    );
  }

  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const roleLabel = profile?.role === 'admin' ? 'Administrator' : 'Barangay Staff';
  const showTempPasswordPrompt =
    Boolean(user?.user_metadata?.must_change_password) && !tempBannerDismissed;

  const tempPasswordBanner = showTempPasswordPrompt ? (
    <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2.5 dark:border-amber-800 dark:bg-amber-950/60">
      <View className="min-w-[200px] flex-1 flex-row items-center gap-2">
        <MaterialIcons name="warning-amber" size={18} color={colors.warning} />
        <Text className="flex-1 text-xs font-semibold text-amber-900 dark:text-amber-200">
          You are using a temporary password. Update your password now to secure this barangay
          account.
        </Text>
      </View>
      <View className="flex-row items-center gap-2">
        <Button
          label="Change Password"
          size="sm"
          variant="primary"
          onPress={() => setChangePasswordOpen(true)}
        />
        <Pressable onPress={() => setTempBannerDismissed(true)} hitSlop={8}>
          <MaterialIcons name="close" size={18} color={colors.inkMuted} />
        </Pressable>
      </View>
    </View>
  ) : null;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  }

  if (isDesktop) {
    return (
      <View className="flex-1 flex-row bg-surface-muted">
        {/* Frosted Glass Desktop Sidebar */}
        <GlassSurface
          intensity="regular"
          borderRadius={0}
          style={{
            width: 268,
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
                <View className="self-start rounded-full border border-primary-200 bg-primary-50 px-2.5 py-0.5">
                  <Text className="text-[11px] font-bold uppercase tracking-wider text-primary">
                    Staff Web Portal
                  </Text>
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
                  {profile?.full_name ?? 'Staff'}
                </Text>
                <Text className="text-xs text-ink-muted" numberOfLines={1}>
                  {user?.email ?? ''}
                </Text>
                <Text className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  {roleLabel}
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

        {/* Main Content Area */}
        <View className="flex-1 bg-surface-muted">
          {tempPasswordBanner}
          <AnimatedScreenTransition routeKey={pathname}>
            <Slot />
          </AnimatedScreenTransition>
        </View>

        <ChangePasswordModal
          visible={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
          isTemporaryPassword
          onSuccess={() => setTempBannerDismissed(true)}
        />
      </View>
    );
  }

  // Responsive mobile / tablet shell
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
                <Text className="text-base font-bold text-ink">DocuDash Staff</Text>
                <Text className="text-[11px] font-medium text-ink-subtle">
                  {profile?.full_name ?? roleLabel}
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
        <View className="flex-1">
          {tempPasswordBanner}
          <AnimatedScreenTransition routeKey={pathname}>
            <Slot />
          </AnimatedScreenTransition>
        </View>
      </GlassBlurTarget>

      <FloatingPillNavBar
        maxWidth={540}
        blurTarget={portalContentRef}
        items={MOBILE_NAV_ITEMS.map((item) => ({
          key: item.href,
          label: item.shortLabel,
          icon: item.icon,
          active:
            item.href === '/(admin)/documents'
              ? item.isActive(pathname) || pathname.startsWith('/forms')
              : item.isActive(pathname),
          onPress: () => router.replace(item.href),
        }))}
      />

      <ChangePasswordModal
        visible={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
        isTemporaryPassword
        onSuccess={() => setTempBannerDismissed(true)}
      />
    </View>
  );
}
