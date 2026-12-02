import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, Tabs, useSegments } from 'expo-router';
import { useRef, type ComponentProps, type ComponentRef } from 'react';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import {
  FloatingPillNavBar,
  type FloatingPillNavItem,
} from '@/components/FloatingPillNavBar';
import { GlassBlurTarget, GlassSurface } from '@/components/GlassSurface';
import { ScalePressable } from '@/components/MotionPrimitives';
import { NotificationBellButton } from '@/components/NotificationInboxModal';
import { SettingsButton } from '@/components/SettingsModal';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];
type TabsBarRenderer = NonNullable<ComponentProps<typeof Tabs>['tabBar']>;
type TabBarProps = Parameters<TabsBarRenderer>[0];

const TAB_CONFIG: Record<string, { label: string; icon: MaterialIconName }> = {
  index: { label: 'Dashboard', icon: 'dashboard' },
  'request-new': { label: 'New Request', icon: 'post-add' },
  profile: { label: 'Profile', icon: 'person' },
};

function ResidentTabBar({ state, descriptors, emitter, navigateToTab }: TabBarProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { profile, user } = useAuth();
  const isDesktop = width >= DESKTOP_BREAKPOINT;

  const items: FloatingPillNavItem[] = state.routes
    .filter((route) => !descriptors[route.key]?.options?.hidden)
    .map((route) => {
      const descriptor = descriptors[route.key];
      const options = descriptor?.options;
      const config = TAB_CONFIG[route.name];
      const label =
        typeof options?.tabBarLabel === 'string'
          ? options.tabBarLabel
          : options?.title ?? config?.label ?? route.name;
      const active = state.routes[state.index]?.key === route.key;

      return {
        key: route.key,
        label,
        icon: config?.icon ?? 'circle',
        active,
        accessibilityLabel: options?.tabBarAccessibilityLabel,
        onPress: () => {
          const event = emitter.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });

          if (!active && !event.defaultPrevented) {
            navigateToTab(route.key);
          }
        },
        onLongPress: () => {
          emitter.emit({
            type: 'tabLongPress',
            target: route.key,
          });
        },
      };
    });

  if (!isDesktop) {
    return <FloatingPillNavBar items={items} maxWidth={420} />;
  }

  return (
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
                Resident Portal
              </Text>
            </View>
          </View>

          <View className="gap-1.5">
            {items.map((item) => (
              <ScalePressable
                key={item.key}
                onPress={item.onPress}
                onLongPress={item.onLongPress}
                pressedScale={0.98}
                accessibilityRole="tab"
                accessibilityState={{ selected: item.active }}
                accessibilityLabel={item.accessibilityLabel ?? item.label}
                className={`flex-row items-center gap-3 rounded-full px-4 py-3 ${
                  item.active ? 'bg-primary' : 'bg-transparent'
                }`}
                pressableStyle={({ pressed }) =>
                  !item.active && pressed
                    ? {
                        backgroundColor: isDark
                          ? 'rgba(255, 255, 255, 0.06)'
                          : 'rgba(15, 23, 42, 0.05)',
                      }
                    : undefined
                }
              >
                <MaterialIcons
                  name={item.icon}
                  size={20}
                  color={item.active ? '#FFFFFF' : colors.inkMuted}
                />
                <Text
                  className={`text-sm ${
                    item.active ? 'font-bold text-white' : 'font-semibold text-ink-muted'
                  }`}
                >
                  {item.label}
                </Text>
              </ScalePressable>
            ))}
          </View>
        </View>

        <View className="gap-3 border-t border-border pt-4">
          <View className="gap-0.5 px-2">
            <Text className="text-sm font-bold text-ink" numberOfLines={1}>
              {profile?.full_name ?? 'Resident'}
            </Text>
            {user?.email ? (
              <Text className="text-xs text-ink-muted" numberOfLines={1}>
                {user.email}
              </Text>
            ) : null}
            {profile?.barangay_name ? (
              <Text
                className="text-[11px] font-semibold uppercase tracking-wider text-primary"
                numberOfLines={1}
              >
                {profile.barangay_name}
              </Text>
            ) : null}
          </View>
          <View className="flex-row items-center gap-2">
            <NotificationBellButton />
            <View className="flex-1">
              <SettingsButton compact fullWidth />
            </View>
          </View>
        </View>
      </View>
    </GlassSurface>
  );
}

function renderResidentTabBar(props: TabBarProps) {
  return <ResidentTabBar {...props} />;
}

function renderHiddenTabBar() {
  return null;
}

const MOBILE_TAB_ITEMS: {
  key: 'index' | 'request-new' | 'profile';
  label: string;
  icon: MaterialIconName;
  href: '/(resident)/(tabs)' | '/(resident)/(tabs)/request-new' | '/(resident)/(tabs)/profile';
}[] = [
  { key: 'index', label: 'Dashboard', icon: 'dashboard', href: '/(resident)/(tabs)' },
  {
    key: 'request-new',
    label: 'New Request',
    icon: 'post-add',
    href: '/(resident)/(tabs)/request-new',
  },
  { key: 'profile', label: 'Profile', icon: 'person', href: '/(resident)/(tabs)/profile' },
];

export default function ResidentTabsLayout() {
  const { width } = useWindowDimensions();
  const { colors, glassEffectsEnabled } = useTheme();
  const segments = useSegments();
  const tabsContentRef = useRef<ComponentRef<typeof View> | null>(null);
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const sceneBackground =
    Platform.OS !== 'web' && glassEffectsEnabled ? 'transparent' : colors.surfaceMuted;

  const lastSegment = segments[segments.length - 1];
  const activeTabKey: 'index' | 'request-new' | 'profile' =
    lastSegment === 'request-new' || lastSegment === 'profile' ? lastSegment : 'index';

  const mobileItems: FloatingPillNavItem[] = MOBILE_TAB_ITEMS.map((item) => ({
    key: item.key,
    label: item.label,
    icon: item.icon,
    active: activeTabKey === item.key,
    onPress: () => {
      if (activeTabKey !== item.key) {
        router.navigate(item.href);
      }
    },
  }));

  const tabsNavigator = (
    <Tabs
      tabBar={isDesktop ? renderResidentTabBar : renderHiddenTabBar}
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        tabBarPosition: isDesktop ? 'left' : 'bottom',
        sceneStyle: {
          backgroundColor: sceneBackground,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ focused, size }) => (
            <MaterialIcons
              name="dashboard"
              size={size}
              color={focused ? colors.primary : colors.inkSubtle}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="request-new"
        options={{
          title: 'New Request',
          tabBarIcon: ({ focused, size }) => (
            <MaterialIcons
              name="post-add"
              size={size}
              color={focused ? colors.primary : colors.inkSubtle}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused, size }) => (
            <MaterialIcons
              name="person"
              size={size}
              color={focused ? colors.primary : colors.inkSubtle}
            />
          ),
        }}
      />
    </Tabs>
  );

  if (isDesktop) {
    return tabsNavigator;
  }

  return (
    <View className="flex-1" style={{ backgroundColor: sceneBackground }}>
      <GlassBlurTarget targetRef={tabsContentRef} style={{ flex: 1 }}>
        {tabsNavigator}
      </GlassBlurTarget>
      <FloatingPillNavBar items={mobileItems} maxWidth={420} blurTarget={tabsContentRef} />
    </View>
  );
}
