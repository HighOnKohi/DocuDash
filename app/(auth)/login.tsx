import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Link, router } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { BotProtectionField } from '@/components/BotProtectionField';
import { Button } from '@/components/Button';
import { DesktopAuthShell } from '@/components/DesktopAuthShell';
import { GlassModal, useGlassCanvasStyle } from '@/components/GlassSurface';
import { FadeSlideIn, MOTION_DURATION, ScalePressable } from '@/components/MotionPrimitives';
import { SettingsButton } from '@/components/SettingsModal';
import { SocialAuthButtons } from '@/components/SocialAuthButtons';
import { Banner } from '@/components/StateView';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { sendPasswordReset } from '@/services/authService';
import { toServiceError } from '@/services/supabase';
import type { BotVerifyResponse, OAuthProvider } from '@/types/database';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const { signIn, signInWithOAuth, signInWithGoogleIdToken, configError } = useAuth();
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordHidden, setPasswordHidden] = useState(true);
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [oauthProvider, setOauthProvider] = useState<OAuthProvider | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [botVerification, setBotVerification] = useState<BotVerifyResponse | null>(null);
  const [botResetKey, setBotResetKey] = useState(0);

  const [resetVisible, setResetVisible] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSending, setResetSending] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const requiresBotProtection = Platform.OS === 'web';
  const isBusy = submitting || oauthProvider !== null;
  const isHumanVerified = !requiresBotProtection || Boolean(botVerification);
  const canSubmit = Boolean(email.trim() && password && isHumanVerified && !configError && !isBusy);

  const handleResetBotCheck = useCallback(() => {
    setBotVerification(null);
  }, []);

  async function handleSubmit() {
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    if (requiresBotProtection && !botVerification) {
      setErrorMessage('Please complete the "I am not a robot" security check before signing in.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn({ email, password });
      // Root layout's Stack.Protected redirects automatically based on profile.role.
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      setErrorMessage(
        toServiceError(error, 'Unable to sign in. Please check your credentials.').message
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOAuthLogin(provider: OAuthProvider) {
    setErrorMessage(null);

    if (requiresBotProtection && !botVerification) {
      setErrorMessage(
        'Please complete the "I am not a robot" security check before continuing with Google.'
      );
      return;
    }

    setOauthProvider(provider);
    try {
      const result = await signInWithOAuth(provider);
      if (result.status === 'cancelled') {
        setOauthProvider(null);
      }
      // On web, browser redirects to /auth-callback; on native, AuthContext updates session.
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      setErrorMessage(toServiceError(error, 'Unable to sign in with Google.').message);
    } finally {
      setOauthProvider(null);
    }
  }

  async function handleGoogleIdToken(idToken: string, nonce?: string) {
    setErrorMessage(null);
    if (requiresBotProtection && !botVerification) {
      setErrorMessage(
        'Please complete the "I am not a robot" security check before continuing with Google.'
      );
      return;
    }

    setOauthProvider('google');
    try {
      await signInWithGoogleIdToken(idToken, nonce);
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      setErrorMessage(toServiceError(error, 'Unable to sign in with Google.').message);
    } finally {
      setOauthProvider(null);
    }
  }

  function handleOpenResetModal() {
    setResetEmail(email.trim());
    setResetFeedback(null);
    setResetVisible(true);
  }

  async function handleSendReset() {
    setResetFeedback(null);
    if (!resetEmail.trim()) {
      setResetFeedback({ tone: 'error', message: 'Please enter your account email address.' });
      return;
    }

    setResetSending(true);
    try {
      await sendPasswordReset(resetEmail);
      setResetFeedback({
        tone: 'success',
        message: `If an account exists for ${resetEmail.trim().toLowerCase()}, a password reset link has been sent.`,
      });
    } catch (error) {
      setResetFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to send password reset email.').message,
      });
    } finally {
      setResetSending(false);
    }
  }

  const formInputsSection = (
    <View className="gap-3.5">
      <View
        className={`rounded-2xl border bg-surface-input px-4 py-3 ${
          focusedField === 'email' ? 'border-primary' : 'border-transparent'
        } ${submitting ? 'opacity-70' : ''}`}
      >
        <Text className="text-xs font-semibold text-primary">Email address</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Enter email address"
          placeholderTextColor={colors.inkSubtle}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          editable={!submitting}
          onFocus={() => setFocusedField('email')}
          onBlur={() => setFocusedField(null)}
          returnKeyType="next"
          className="mt-1 min-h-[28px] p-0 text-base font-medium text-ink"
          accessibilityLabel="Email address"
        />
      </View>

      <View
        className={`flex-row items-center rounded-2xl border bg-surface-input px-4 py-3 ${
          focusedField === 'password' ? 'border-primary' : 'border-transparent'
        } ${submitting ? 'opacity-70' : ''}`}
      >
        <View className="flex-1">
          <Text className="text-xs font-semibold text-primary">Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Enter password"
            placeholderTextColor={colors.inkSubtle}
            secureTextEntry={passwordHidden}
            autoCapitalize="none"
            autoComplete="current-password"
            editable={!submitting}
            onFocus={() => setFocusedField('password')}
            onBlur={() => setFocusedField(null)}
            onSubmitEditing={() => {
              if (canSubmit) void handleSubmit();
            }}
            returnKeyType="go"
            className="mt-1 min-h-[28px] p-0 text-base font-medium text-ink"
            accessibilityLabel="Password"
          />
        </View>

        <Pressable
          onPress={() => setPasswordHidden((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={passwordHidden ? 'Show password' : 'Hide password'}
          hitSlop={10}
          className="ml-2 p-1"
        >
          <MaterialIcons
            name={passwordHidden ? 'visibility-off' : 'visibility'}
            size={22}
            color={colors.inkMuted}
          />
        </Pressable>
      </View>

      <Pressable
        onPress={handleOpenResetModal}
        accessibilityRole="button"
        accessibilityLabel="Forgot your password"
        hitSlop={8}
        className="self-center py-1"
      >
        <Text className="text-sm font-semibold text-primary">Forgot your password?</Text>
      </Pressable>

      {requiresBotProtection ? (
        <BotProtectionField
          key={botResetKey}
          disabled={isBusy || Boolean(configError)}
          verifiedToken={botVerification?.verifiedToken ?? null}
          expiresAt={botVerification?.expiresAt ?? null}
          onVerified={setBotVerification}
          onReset={handleResetBotCheck}
        />
      ) : null}
    </View>
  );

  const ctaSection = (
    <View className="gap-4 pt-4">
      {errorMessage ? <Banner tone="error" message={errorMessage} /> : null}

      <ScalePressable
        onPress={() => void handleSubmit()}
        disabled={!canSubmit}
        pressedScale={0.97}
        containerStyle={{ width: '100%' }}
        accessibilityRole="button"
        accessibilityLabel="Sign In"
        accessibilityState={{ disabled: !canSubmit, busy: submitting }}
        className={`min-h-[54px] w-full flex-row items-center justify-center gap-2 rounded-full bg-primary px-6 ${
          !canSubmit && !submitting ? 'opacity-45' : ''
        }`}
      >
        {submitting ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text className="text-base font-bold text-white">Sign In</Text>
        )}
      </ScalePressable>

      <View className="flex-row items-center gap-3">
        <View className="h-[1px] flex-1 bg-border" />
        <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
          or continue with
        </Text>
        <View className="h-[1px] flex-1 bg-border" />
      </View>

      <SocialAuthButtons
        mode="signin"
        disabled={Boolean(configError) || submitting || !isHumanVerified}
        loadingProvider={oauthProvider}
        onPressProvider={(provider) => void handleOAuthLogin(provider)}
        enableWebGis={requiresBotProtection && isHumanVerified}
        onGoogleIdToken={(idToken, nonce) => void handleGoogleIdToken(idToken, nonce)}
        onGoogleError={setErrorMessage}
        helperText={
          requiresBotProtection && !isHumanVerified
            ? 'Complete Bot Protection above to unlock Sign In and Google.'
            : undefined
        }
      />

      <View className="flex-row items-center justify-center gap-1.5 pt-1">
        <Text className="text-sm text-ink-muted">New resident?</Text>
        <Link href="/(auth)/register" asChild>
          <Pressable hitSlop={8}>
            <Text className="text-sm font-semibold text-primary">Create an account</Text>
          </Pressable>
        </Link>
      </View>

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
    </View>
  );

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-surface-muted"
      style={glassCanvasStyle}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {isDesktop ? (
        <DesktopAuthShell
          activeRoute="login"
          headline="Welcome back to DocuDash."
          subtitle="Track your barangay requests in real time, download GCash QR details, and claim at your counter window."
          rightMaxWidth={460}
        >
          <View className="gap-5">
            <View className="gap-1">
              <Text className="text-2xl font-extrabold tracking-tight text-ink">Sign In</Text>
              <Text className="text-sm text-ink-muted">
                Access your Resident, Barangay Staff, or App Manager portal.
              </Text>
            </View>

            {configError ? <Banner tone="warning" message={configError} /> : null}

            {formInputsSection}
            {ctaSection}
          </View>
        </DesktopAuthShell>
      ) : (
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: insets.top + 14,
            paddingBottom: insets.bottom + 24,
            paddingHorizontal: 24,
          }}
        >
          <View className="mx-auto w-full max-w-md flex-1 justify-between">
            {/* Minimal top bar */}
            <View className="flex-row items-center justify-between">
              <Pressable
                onPress={() => router.replace('/(auth)')}
                accessibilityRole="button"
                accessibilityLabel="Back to home"
                hitSlop={8}
                className="flex-row items-center gap-1.5 rounded-full py-1.5 pr-2"
              >
                <MaterialIcons name="arrow-back" size={20} color={colors.inkMuted} />
                <Text className="text-sm font-medium text-ink-muted">Back</Text>
              </Pressable>

              <SettingsButton compact />
            </View>

            {/* Main centered content */}
            <FadeSlideIn duration={MOTION_DURATION.enter} className="my-auto gap-7 py-8">
              {/* Centered Brand Identity */}
              <View className="items-center gap-3">
                <Image
                  source={logoSource}
                  resizeMode="contain"
                  style={{ width: 64, height: 64, borderRadius: 16 }}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
                <View className="items-center gap-0.5">
                  <Text className="text-3xl font-extrabold tracking-tight text-ink">
                    DocuDash
                  </Text>
                  <Text className="text-xs font-medium uppercase tracking-widest text-ink-subtle">
                    Barangay Document Services
                  </Text>
                </View>
              </View>

              {configError ? <Banner tone="warning" message={configError} /> : null}

              {/* Cardless soft-filled banking inputs */}
              {formInputsSection}
            </FadeSlideIn>

            {/* Bottom-anchored CTA */}
            <FadeSlideIn delay={70} duration={MOTION_DURATION.enter}>
              {ctaSection}
            </FadeSlideIn>
          </View>
        </ScrollView>
      )}

      {/* Forgot Password Modal */}
      <GlassModal
        visible={resetVisible}
        onRequestClose={() => setResetVisible(false)}
        maxWidth={448}
        padding={20}
      >
        <View className="mb-4 flex-row items-center justify-between">
          <View className="gap-0.5">
            <Text className="text-lg font-bold text-ink">Reset your password</Text>
            <Text className="text-xs text-ink-muted">
              We&apos;ll send a reset link to your registered email.
            </Text>
          </View>
          <Pressable
            onPress={() => setResetVisible(false)}
            accessibilityRole="button"
            accessibilityLabel="Close password reset"
            hitSlop={8}
            className="rounded-full p-1"
          >
            <MaterialIcons name="close" size={20} color={colors.inkMuted} />
          </Pressable>
        </View>

        <View className="gap-4">
          {resetFeedback ? (
            <Banner tone={resetFeedback.tone} message={resetFeedback.message} />
          ) : null}

          <View className="rounded-2xl border border-border-strong bg-surface-input px-4 py-3">
            <Text className="text-xs font-semibold text-primary">Email address</Text>
            <TextInput
              value={resetEmail}
              onChangeText={setResetEmail}
              placeholder="Enter your email address"
              placeholderTextColor={colors.inkSubtle}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              editable={!resetSending}
              className="mt-1 min-h-[28px] p-0 text-base font-medium text-ink"
              accessibilityLabel="Reset email address"
            />
          </View>

          <View className="flex-row items-center justify-end gap-2.5">
            <Button
              label="Cancel"
              variant="outline"
              size="sm"
              disabled={resetSending}
              onPress={() => setResetVisible(false)}
            />
            <Button
              label="Send Reset Link"
              variant="primary"
              size="sm"
              loading={resetSending}
              onPress={() => void handleSendReset()}
            />
          </View>
        </View>
      </GlassModal>
    </KeyboardAvoidingView>
  );
}
