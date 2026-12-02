import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { FadeSlideIn, MOTION_DURATION, ScalePressable } from '@/components/MotionPrimitives';
import { Banner } from '@/components/StateView';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { completeAuthCallbackFromUrl, isStaffRole } from '@/services/authService';
import { toServiceError } from '@/services/supabase';

/**
 * Auth redirect landing screen (`/auth-callback` on Web and `docudash://auth-callback`
 * on Native). Completes OAuth redirects as well as domain-branded `token_hash`
 * email confirmation links (so emails never expose `*.supabase.co` links).
 */
export default function AuthCallbackScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { syncOAuthSession } = useAuth();
  const linkingUrl = Linking.useLinkingURL();
  const routeParams = useLocalSearchParams<{
    code?: string;
    token_hash?: string;
    type?: string;
    error?: string;
    error_description?: string;
  }>();

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmedOnly, setConfirmedOnly] = useState(false);

  const isEmailVerification = Boolean(
    (typeof routeParams.token_hash === 'string' && routeParams.token_hash) ||
      (Platform.OS === 'web' &&
        typeof window !== 'undefined' &&
        /[?&#]token_hash=/i.test(window.location?.href ?? ''))
  );

  useEffect(() => {
    let active = true;

    const normalizedType =
      typeof routeParams.type === 'string' ? routeParams.type.trim().toLowerCase() : '';
    const webHasRecovery =
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      /[?&#]type=recovery(?:&|$)/i.test(window.location?.href ?? '');

    if (normalizedType === 'recovery' || webHasRecovery) {
      router.replace({
        pathname: '/reset-password',
        params: {
          ...(typeof routeParams.token_hash === 'string' && routeParams.token_hash
            ? { token_hash: routeParams.token_hash }
            : {}),
          ...(typeof routeParams.code === 'string' && routeParams.code
            ? { code: routeParams.code }
            : {}),
          type: 'recovery',
        },
      });
      return () => {
        active = false;
      };
    }

    const queryParts = new URLSearchParams();
    if (typeof routeParams.code === 'string' && routeParams.code) {
      queryParts.set('code', routeParams.code);
    }
    if (typeof routeParams.token_hash === 'string' && routeParams.token_hash) {
      queryParts.set('token_hash', routeParams.token_hash);
    }
    if (normalizedType) {
      queryParts.set('type', normalizedType);
    }
    if (typeof routeParams.error === 'string' && routeParams.error) {
      queryParts.set('error', routeParams.error);
    }
    if (typeof routeParams.error_description === 'string' && routeParams.error_description) {
      queryParts.set('error_description', routeParams.error_description);
    }

    const fallbackParamUrl = queryParts.toString()
      ? `https://localhost/auth-callback?${queryParts.toString()}`
      : null;
    const candidateUrl =
      Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.href
        ? window.location.href
        : linkingUrl || fallbackParamUrl;

    void completeAuthCallbackFromUrl(candidateUrl)
      .then(async (result) => {
        if (!active) return;

        if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history?.replaceState) {
          window.history.replaceState({}, '', '/auth-callback');
        }

        if (result.session) {
          const { profile, isAppManager } = await syncOAuthSession(result.session);
          if (!active) return;

          if (isAppManager) {
            router.replace('/(manager)');
          } else if (!profile) {
            router.replace('/complete-profile');
          } else if (isStaffRole(profile.role)) {
            router.replace('/(admin)');
          } else {
            router.replace('/(resident)/(tabs)');
          }
          return;
        }

        if (result.confirmedEmail) {
          setConfirmedOnly(true);
        }
      })
      .catch((error) => {
        if (!active) return;
        setErrorMessage(
          toServiceError(error, 'Unable to complete verification. Please try again.').message
        );
      });

    return () => {
      active = false;
    };
  }, [
    linkingUrl,
    routeParams.code,
    routeParams.token_hash,
    routeParams.type,
    routeParams.error,
    routeParams.error_description,
    syncOAuthSession,
  ]);

  return (
    <View
      className="flex-1 items-center justify-center bg-surface px-6"
      style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
    >
      <FadeSlideIn
        key={errorMessage ? 'error' : confirmedOnly ? 'confirmed' : 'loading'}
        duration={MOTION_DURATION.enter}
        className="w-full max-w-md items-center gap-5"
      >
        <Image
          source={logoSource}
          resizeMode="contain"
          style={{ width: 64, height: 64, borderRadius: 16 }}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />

        {errorMessage ? (
          <>
            <View className="items-center gap-1.5">
              <View className="h-12 w-12 items-center justify-center rounded-full bg-red-50 dark:bg-red-950/50">
                <MaterialIcons name="error-outline" size={26} color={colors.danger} />
              </View>
              <Text className="text-center text-xl font-extrabold text-ink">
                Verification could not finish
              </Text>
            </View>

            <View className="w-full">
              <Banner tone="error" message={errorMessage} />
            </View>

            <ScalePressable
              onPress={() => router.replace('/(auth)/login')}
              pressedScale={0.97}
              containerStyle={{ width: '100%' }}
              accessibilityRole="button"
              accessibilityLabel="Back to Sign In"
              className="min-h-[52px] w-full flex-row items-center justify-center rounded-full bg-primary px-6"
            >
              <Text className="text-base font-bold text-white">Back to Sign In</Text>
            </ScalePressable>
          </>
        ) : confirmedOnly ? (
          <>
            <View className="items-center gap-1.5">
              <View className="h-12 w-12 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/50">
                <MaterialIcons name="check-circle-outline" size={28} color={colors.success} />
              </View>
              <Text className="text-center text-xl font-extrabold text-ink">
                Email Confirmed!
              </Text>
              <Text className="text-center text-sm text-ink-muted">
                Your email address has been verified. Sign in to access DocuDash.
              </Text>
            </View>

            <ScalePressable
              onPress={() => router.replace('/(auth)/login')}
              pressedScale={0.97}
              containerStyle={{ width: '100%' }}
              accessibilityRole="button"
              accessibilityLabel="Go to Sign In"
              className="min-h-[52px] w-full flex-row items-center justify-center rounded-full bg-primary px-6"
            >
              <Text className="text-base font-bold text-white">Go to Sign In</Text>
            </ScalePressable>
          </>
        ) : (
          <View className="items-center gap-3">
            <ActivityIndicator size="large" color={colors.primary} />
            <Text className="text-lg font-bold text-ink">
              {isEmailVerification ? 'Confirming your email...' : 'Completing sign-in...'}
            </Text>
            <Text className="text-center text-sm text-ink-muted">
              Verifying your account details and redirecting you securely.
            </Text>
          </View>
        )}
      </FadeSlideIn>
    </View>
  );
}
