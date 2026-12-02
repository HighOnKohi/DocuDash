import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useCallback, useState, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { BotProtectionField } from '@/components/BotProtectionField';
import { DesktopAuthShell } from '@/components/DesktopAuthShell';
import {
  GlassGroup,
  GlassModal,
  GlassSurface,
  useGlassCanvasStyle,
} from '@/components/GlassSurface';
import {
  GoogleWebSignInButton,
  isWebGoogleGisConfigured,
} from '@/components/GoogleWebSignInButton';
import {
  FadeSlideIn,
  getStaggerDelay,
  MOTION_DURATION,
  ScalePressable,
} from '@/components/MotionPrimitives';
import { PrivacyPolicyModal } from '@/components/PrivacyPolicyModal';
import { SettingsButton } from '@/components/SettingsModal';
import { SocialAuthButtons } from '@/components/SocialAuthButtons';
import { Banner } from '@/components/StateView';
import { TermsModal } from '@/components/TermsModal';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { toServiceError } from '@/services/supabase';
import type { BotVerifyResponse, OAuthProvider } from '@/types/database';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

const HIGHLIGHTS: { icon: MaterialIconName; label: string }[] = [
  { icon: 'post-add', label: 'Request Online' },
  { icon: 'event-available', label: 'Book a Slot' },
  { icon: 'qr-code-2', label: 'QR Pickup' },
];

/**
 * Clean, banking-app style public entry screen shown to unauthenticated
 * visitors at `/` (inside `(auth)` so redirects between `(auth)`, `(resident)`,
 * and `(admin)` never collide on `/`).
 */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const { configError, signInWithOAuth, signInWithGoogleIdToken } = useAuth();
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const [privacyVisible, setPrivacyVisible] = useState(false);
  const [termsVisible, setTermsVisible] = useState(false);

  const [googleModalVisible, setGoogleModalVisible] = useState(false);
  const [botVerification, setBotVerification] = useState<BotVerifyResponse | null>(null);
  const [botResetKey, setBotResetKey] = useState(0);
  const [oauthLoadingProvider, setOauthLoadingProvider] = useState<OAuthProvider | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [webGisFallback, setWebGisFallback] = useState(false);

  const requiresBotProtection = Platform.OS === 'web';
  const useWebGis =
    requiresBotProtection && isWebGoogleGisConfigured() && !webGisFallback;

  const handleResetBotCheck = useCallback(() => {
    setBotVerification(null);
  }, []);

  function handleOpenGoogleModal() {
    setOauthError(null);
    setBotVerification(null);
    setWebGisFallback(false);
    setBotResetKey((k) => k + 1);
    setGoogleModalVisible(true);
  }

  function handleCloseGoogleModal() {
    if (oauthLoadingProvider) return;
    setGoogleModalVisible(false);
    setOauthError(null);
    setBotVerification(null);
    setWebGisFallback(false);
  }

  async function handleGoogleIdToken(idToken: string, nonce?: string) {
    setOauthError(null);
    setOauthLoadingProvider('google');
    try {
      const result = await signInWithGoogleIdToken(idToken, nonce);
      if (result.status === 'authenticated') {
        setGoogleModalVisible(false);
      }
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      setOauthError(toServiceError(error, 'Unable to continue with Google.').message);
    } finally {
      setOauthLoadingProvider(null);
    }
  }

  async function handleStartGoogleOAuth(verified?: BotVerifyResponse) {
    if (verified) {
      setBotVerification(verified);
    }
    setOauthError(null);
    setOauthLoadingProvider('google');
    try {
      const result = await signInWithOAuth('google');
      if (result.status === 'cancelled') {
        setGoogleModalVisible(false);
        setBotVerification(null);
        setBotResetKey((k) => k + 1);
      } else if (result.status === 'authenticated') {
        setGoogleModalVisible(false);
      }
      // On web, browser redirects to /auth-callback.
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      setOauthError(toServiceError(error, 'Unable to continue with Google.').message);
    } finally {
      setOauthLoadingProvider(null);
    }
  }

  const ctaZone = (
    <View className="gap-3 pt-4">
      <ScalePressable
        onPress={() => router.push('/(auth)/login')}
        pressedScale={0.97}
        accessibilityRole="button"
        accessibilityLabel="Sign In"
        className="min-h-[54px] w-full flex-row items-center justify-center rounded-full bg-primary px-6"
      >
        <Text className="text-base font-bold text-white">Sign In</Text>
      </ScalePressable>

      <ScalePressable
        onPress={() => router.push('/(auth)/register')}
        pressedScale={0.97}
        accessibilityRole="button"
        accessibilityLabel="Create Resident Account"
        className="min-h-[54px] w-full flex-row items-center justify-center rounded-full border border-border-strong bg-surface-input px-6"
      >
        <Text className="text-base font-semibold text-ink">Create Resident Account</Text>
      </ScalePressable>

      <View className="flex-row items-center gap-3 py-0.5">
        <View className="h-[1px] flex-1 bg-border" />
        <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">or</Text>
        <View className="h-[1px] flex-1 bg-border" />
      </View>

      {!requiresBotProtection && oauthError ? (
        <Banner tone="error" message={oauthError} />
      ) : null}

      <SocialAuthButtons
        mode="signin"
        disabled={Boolean(configError)}
        loadingProvider={oauthLoadingProvider}
        onPressProvider={() => {
          if (requiresBotProtection) {
            handleOpenGoogleModal();
          } else {
            void handleStartGoogleOAuth();
          }
        }}
        helperText="New Google users will still complete resident details & RA 10173 consent next."
      />

      <Pressable
        onPress={() => router.push('/(auth)/barangay-admin-request')}
        accessibilityRole="button"
        accessibilityLabel="Request Barangay Admin Access"
        hitSlop={6}
        className="py-1"
      >
        <Text className="text-center text-xs font-semibold text-primary">
          Barangay Official? Request Admin Access
        </Text>
      </Pressable>

      <Text className="pt-2 text-center text-[11px] leading-4 text-ink-subtle">
        Protected under RA 10173 · Uploaded IDs are purged after 30 days.
      </Text>
      <View className="flex-row flex-wrap items-center justify-center gap-x-2 gap-y-1 pb-2">
        <Pressable
          onPress={() => setPrivacyVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="View Privacy Policy"
          hitSlop={6}
          className="px-0.5"
        >
          <Text className="text-center text-xs font-semibold text-primary underline">
            Privacy Policy
          </Text>
        </Pressable>
        <Text className="text-xs text-ink-subtle">·</Text>
        <Pressable
          onPress={() => setTermsVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="View Terms and Conditions"
          hitSlop={6}
          className="px-0.5"
        >
          <Text className="text-center text-xs font-semibold text-primary underline">
            Terms &amp; Conditions
          </Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <>
      {isDesktop ? (
        <DesktopAuthShell activeRoute="welcome" rightMaxWidth={440}>
          <View className="gap-4">
            <View className="items-center gap-2 pb-1">
              <Image
                source={logoSource}
                resizeMode="contain"
                style={{ width: 56, height: 56, borderRadius: 14 }}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              <Text className="text-center text-2xl font-extrabold tracking-tight text-ink">
                Welcome to DocuDash
              </Text>
              <Text className="text-center text-sm text-ink-muted">
                Sign in or register as a resident to submit barangay requests online.
              </Text>
            </View>

            {configError ? (
              <Banner tone="warning" title="Configuration needed" message={configError} />
            ) : null}

            {ctaZone}
          </View>
        </DesktopAuthShell>
      ) : (
        <ScrollView
          className="flex-1 bg-surface-muted"
          style={glassCanvasStyle}
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: insets.top + 14,
            paddingBottom: insets.bottom + 24,
            paddingHorizontal: 24,
          }}
        >
          <View className="mx-auto w-full max-w-md flex-1 justify-between">
            {/* Minimal top bar */}
            <View className="flex-row items-center justify-end">
              <SettingsButton compact />
            </View>

            {/* Centered hero */}
            <View className="my-auto items-center gap-6 py-8">
              <FadeSlideIn
                delay={getStaggerDelay(0)}
                duration={MOTION_DURATION.enter}
                className="items-center gap-6"
              >
                <Image
                  source={logoSource}
                  resizeMode="contain"
                  style={{ width: 80, height: 80, borderRadius: 20 }}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />

                <View className="items-center gap-2">
                  <Text className="text-center text-3xl font-extrabold tracking-tight text-ink">
                    DocuDash
                  </Text>
                  <Text className="max-w-xs text-center text-base leading-6 text-ink-muted">
                    Barangay documents, without the long queue.
                  </Text>
                </View>
              </FadeSlideIn>

              <FadeSlideIn delay={getStaggerDelay(2)} duration={MOTION_DURATION.enter}>
                <GlassGroup
                  spacing={10}
                  className="flex-row flex-wrap items-center justify-center gap-2"
                >
                  {HIGHLIGHTS.map((item) => (
                    <GlassSurface key={item.label} intensity="subtle" interactive borderRadius={9999}>
                      <View className="flex-row items-center gap-1.5 px-3.5 py-2">
                        <MaterialIcons
                          name={item.icon}
                          size={16}
                          color={colors.primary}
                          accessibilityElementsHidden
                          importantForAccessibility="no"
                        />
                        <Text className="text-xs font-semibold text-ink">{item.label}</Text>
                      </View>
                    </GlassSurface>
                  ))}
                </GlassGroup>
              </FadeSlideIn>

              {configError ? (
                <View className="w-full">
                  <Banner tone="warning" title="Configuration needed" message={configError} />
                </View>
              ) : null}
            </View>

            {/* Bottom-anchored CTA zone */}
            <FadeSlideIn delay={getStaggerDelay(4)} duration={MOTION_DURATION.enter}>
              {ctaZone}
            </FadeSlideIn>
          </View>
        </ScrollView>
      )}

      <PrivacyPolicyModal visible={privacyVisible} onClose={() => setPrivacyVisible(false)} />
      <TermsModal visible={termsVisible} onClose={() => setTermsVisible(false)} />

      {/* Human verification gate before launching Google OAuth from Welcome (Web only) */}
      <GlassModal
        visible={requiresBotProtection && googleModalVisible}
        onRequestClose={handleCloseGoogleModal}
        maxWidth={448}
        padding={20}
      >
        <View className="mb-3 flex-row items-start justify-between gap-2">
          <View className="flex-1 gap-0.5">
            <Text className="text-lg font-bold text-ink">Continue with Google</Text>
            <Text className="text-xs leading-4 text-ink-muted">
              Complete human verification first to sign in or register with Google.
            </Text>
          </View>
          <Pressable
            onPress={handleCloseGoogleModal}
            disabled={oauthLoadingProvider !== null}
            accessibilityRole="button"
            accessibilityLabel="Close Google verification"
            hitSlop={8}
            className="rounded-full p-1"
          >
            <MaterialIcons name="close" size={20} color={colors.inkMuted} />
          </Pressable>
        </View>

        <View className="gap-3.5">
          {oauthError ? <Banner tone="error" message={oauthError} /> : null}

          <BotProtectionField
            key={botResetKey}
            disabled={Boolean(configError) || oauthLoadingProvider !== null}
            verifiedToken={botVerification?.verifiedToken ?? null}
            expiresAt={botVerification?.expiresAt ?? null}
            onVerified={(verified) => {
              if (useWebGis) {
                setOauthError(null);
                setBotVerification(verified);
                return;
              }
              void handleStartGoogleOAuth(verified);
            }}
            onReset={handleResetBotCheck}
          />

          {useWebGis && botVerification && oauthLoadingProvider !== 'google' ? (
            <GoogleWebSignInButton
              mode="signin"
              autoPrompt
              onCredential={(idToken, nonce) => void handleGoogleIdToken(idToken, nonce)}
              onError={(message) => setOauthError(message)}
              onUnavailable={() => {
                setWebGisFallback(true);
                void handleStartGoogleOAuth(botVerification);
              }}
            />
          ) : null}

          {oauthLoadingProvider === 'google' ? (
            <View className="flex-row items-center justify-center gap-2 rounded-xl bg-surface-input px-4 py-3">
              <ActivityIndicator size="small" color={colors.primary} />
              <Text className="text-sm font-semibold text-ink">
                Opening Google Sign-In...
              </Text>
            </View>
          ) : null}
        </View>
      </GlassModal>
    </>
  );
}
