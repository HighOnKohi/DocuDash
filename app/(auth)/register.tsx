import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Link, router } from 'expo-router';
import { type ComponentRef, useCallback, useRef, useState } from 'react';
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
import { DesktopAuthTopBar } from '@/components/DesktopAuthShell';
import { GlassSurface, useGlassCanvasStyle } from '@/components/GlassSurface';
import {
  FadeSlideIn,
  ScalePressable,
  StepTransitionView,
} from '@/components/MotionPrimitives';
import {
  INITIAL_PHILIPPINE_ADDRESS_VALUE,
  PhilippineAddressFields,
  type PhilippineAddressValue,
  validateAndResolvePhilippineAddress,
} from '@/components/PhilippineAddressFields';
import { PrivacyPolicyModal } from '@/components/PrivacyPolicyModal';
import { SettingsButton } from '@/components/SettingsModal';
import { SocialAuthButtons } from '@/components/SocialAuthButtons';
import { Banner } from '@/components/StateView';
import { StepProgressBar, type StepProgressItem } from '@/components/StepProgressBar';
import { TermsModal } from '@/components/TermsModal';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { sanitizePhoneInput, validatePhilippinePhoneNumber } from '@/constants/phone';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { toServiceError } from '@/services/supabase';
import type { BotVerifyResponse, OAuthProvider } from '@/types/database';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REGISTER_STEPS: readonly StepProgressItem[] = [
  { key: 'personal', label: 'Personal Details', shortLabel: 'Personal' },
  { key: 'address', label: 'Barangay & Address', shortLabel: 'Address' },
  { key: 'security', label: 'Password & Consent', shortLabel: 'Security' },
];

export default function RegisterScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const { signUp, signInWithOAuth, signInWithGoogleIdToken, configError } = useAuth();
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();

  // Pagination state
  const [currentStep, setCurrentStep] = useState(0);
  const [stepDirection, setStepDirection] = useState<'forward' | 'backward' | 'none'>('none');
  const [highestReachedStep, setHighestReachedStep] = useState(0);

  // Bot protection
  const [botVerification, setBotVerification] = useState<BotVerifyResponse | null>(null);
  const [botResetKey, setBotResetKey] = useState(0);
  const [oauthProvider, setOauthProvider] = useState<OAuthProvider | null>(null);

  // Personal details
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [contactNumber, setContactNumber] = useState('');

  // Philippine PSGC address state
  const [addressValue, setAddressValue] = useState<PhilippineAddressValue>(
    INITIAL_PHILIPPINE_ADDRESS_VALUE
  );

  // Security & agreements
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordHidden, setPasswordHidden] = useState(true);
  const [confirmHidden, setConfirmHidden] = useState(true);
  const [privacyConsentAccepted, setPrivacyConsentAccepted] = useState(false);
  const [privacyModalVisible, setPrivacyModalVisible] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsModalVisible, setTermsModalVisible] = useState(false);

  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const requiresBotProtection = Platform.OS === 'web';
  const isBusy = submitting || oauthProvider !== null;
  const isHumanVerified = !requiresBotProtection || Boolean(botVerification);

  const handleResetBotCheck = useCallback(() => {
    setBotVerification(null);
  }, []);

  function scrollToTop() {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  function validateStep(stepIndex: number): string | null {
    if (stepIndex === 0) {
      if (requiresBotProtection && !botVerification) {
        return 'Please complete the "I am not a robot" verification above first.';
      }
      if (fullName.trim().length < 2) {
        return 'Please enter your full name (at least 2 characters).';
      }
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
        return 'Please enter a valid email address.';
      }
      const phoneCheck = validatePhilippinePhoneNumber(contactNumber);
      if (!phoneCheck.ok) {
        return phoneCheck.error;
      }
      return null;
    }

    if (stepIndex === 1) {
      const resolvedAddress = validateAndResolvePhilippineAddress(addressValue);
      if (!resolvedAddress.ok) {
        return resolvedAddress.error;
      }
      return null;
    }

    if (stepIndex === 2) {
      if (requiresBotProtection && !botVerification) {
        return 'Please complete the "I am not a robot" verification below before creating your account.';
      }
      if (password.length < 8) {
        return 'Password must be at least 8 characters long.';
      }
      if (password !== confirmPassword) {
        return 'Passwords do not match.';
      }
      if (!privacyConsentAccepted) {
        return 'You must agree to the Data Privacy Act (RA 10173) consent notice to register.';
      }
      if (!termsAccepted) {
        return 'You must agree to the Terms & Conditions to register.';
      }
      return null;
    }

    return null;
  }

  function goToStep(targetIndex: number) {
    const clamped = Math.min(Math.max(targetIndex, 0), REGISTER_STEPS.length - 1);
    if (clamped > currentStep) {
      for (let i = currentStep; i < clamped; i += 1) {
        const err = validateStep(i);
        if (err) {
          setCurrentStep(i);
          setErrorMessage(err);
          setErrorCode(null);
          return;
        }
      }
    }
    setErrorMessage(null);
    setErrorCode(null);
    setOauthError(null);
    setStepDirection(clamped > currentStep ? 'forward' : clamped < currentStep ? 'backward' : 'none');
    setCurrentStep(clamped);
    setHighestReachedStep((prev) => Math.max(prev, clamped));
    scrollToTop();
  }

  function handleNextStep() {
    const err = validateStep(currentStep);
    if (err) {
      setErrorMessage(err);
      setErrorCode(null);
      return;
    }
    goToStep(currentStep + 1);
  }

  function handlePrevStep() {
    if (currentStep > 0) {
      goToStep(currentStep - 1);
    }
  }

  async function handleOAuthSignUp(provider: OAuthProvider) {
    setErrorMessage(null);
    setErrorCode(null);
    setOauthError(null);

    if (requiresBotProtection && !botVerification) {
      setOauthError(
        'Please complete the "I am not a robot" verification above before continuing with Google.'
      );
      return;
    }

    setOauthProvider(provider);
    try {
      const result = await signInWithOAuth(provider);
      if (result.status === 'cancelled') {
        setOauthProvider(null);
      }
      // Existing accounts are logged straight into their portal; first-time
      // OAuth users have no `profiles` row yet and route to /complete-profile.
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      setOauthError(toServiceError(error, 'Unable to continue with Google.').message);
    } finally {
      setOauthProvider(null);
    }
  }

  async function handleGoogleIdToken(idToken: string, nonce?: string) {
    setErrorMessage(null);
    setErrorCode(null);
    setOauthError(null);
    if (requiresBotProtection && !botVerification) {
      setOauthError(
        'Please complete the "I am not a robot" verification above before continuing with Google.'
      );
      return;
    }

    setOauthProvider('google');
    try {
      await signInWithGoogleIdToken(idToken, nonce);
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      setOauthError(toServiceError(error, 'Unable to continue with Google.').message);
    } finally {
      setOauthProvider(null);
    }
  }

  async function handleSubmit() {
    setErrorMessage(null);
    setErrorCode(null);
    setOauthError(null);

    for (let i = 0; i <= 2; i += 1) {
      const err = validateStep(i);
      if (err) {
        setCurrentStep(i);
        setErrorMessage(err);
        if (i !== currentStep) scrollToTop();
        return;
      }
    }

    const phoneCheck = validatePhilippinePhoneNumber(contactNumber);
    if (!phoneCheck.ok) {
      setCurrentStep(0);
      setErrorMessage(phoneCheck.error);
      scrollToTop();
      return;
    }

    const resolvedAddress = validateAndResolvePhilippineAddress(addressValue);
    if (!resolvedAddress.ok) {
      setCurrentStep(1);
      setErrorMessage(resolvedAddress.error);
      scrollToTop();
      return;
    }

    setSubmitting(true);
    try {
      const result = await signUp({
        email,
        password,
        fullName,
        address: resolvedAddress.address,
        contactNumber: phoneCheck.normalized,
        barangayCode: resolvedAddress.barangayCode,
        barangayName: resolvedAddress.barangayName,
        cityMunicipality: resolvedAddress.cityMunicipality,
        province: resolvedAddress.province,
        region: resolvedAddress.region,
        privacyConsentAccepted,
        termsAccepted,
      });

      if (result.needsEmailConfirmation) {
        setConfirmationEmail(email.trim().toLowerCase());
      }
      // If email confirmation is disabled, AuthContext updates session/profile and
      // Stack.Protected routes directly to the resident dashboard.
    } catch (error) {
      setBotVerification(null);
      setBotResetKey((k) => k + 1);
      const serviceErr = toServiceError(error, 'Unable to complete registration.');
      setErrorMessage(serviceErr.message);
      setErrorCode(serviceErr.code);
    } finally {
      setSubmitting(false);
    }
  }

  const confirmationView = confirmationEmail ? (
    <View className="my-auto items-center gap-5 py-8">
      <View className="h-16 w-16 items-center justify-center rounded-2xl bg-primary-50">
        <MaterialIcons name="mark-email-read" size={34} color={colors.primary} />
      </View>
      <View className="items-center gap-1.5">
        <Text className="text-center text-2xl font-extrabold text-ink">Verify your email</Text>
        <Text className="text-center text-sm text-ink-muted">
          One quick step before submitting document requests.
        </Text>
      </View>
      <View className="w-full">
        <Banner
          tone="success"
          message={`We sent a verification link to ${confirmationEmail}. Confirm your email, then sign in to your resident account.`}
        />
      </View>
      <Pressable
        onPress={() => router.replace('/(auth)/login')}
        accessibilityRole="button"
        accessibilityLabel="Go to Sign In"
        className="mt-2 min-h-[54px] w-full flex-row items-center justify-center rounded-full bg-primary px-6"
        style={({ pressed }) => (pressed ? { opacity: 0.9 } : undefined)}
      >
        <Text className="text-base font-bold text-white">Go to Sign In</Text>
      </Pressable>
    </View>
  ) : null;

  const verificationSection = (
    <View className="gap-4">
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

      {oauthError ? <Banner tone="error" message={oauthError} /> : null}

      <SocialAuthButtons
        mode="signup"
        disabled={Boolean(configError) || submitting || !isHumanVerified}
        loadingProvider={oauthProvider}
        onPressProvider={(provider) => void handleOAuthSignUp(provider)}
        enableWebGis={requiresBotProtection && isHumanVerified}
        onGoogleIdToken={(idToken, nonce) => void handleGoogleIdToken(idToken, nonce)}
        onGoogleError={setOauthError}
        helperText={
          !requiresBotProtection || isHumanVerified
            ? 'Existing Google accounts will sign in automatically. New Google users will complete resident details and RA 10173 consent next.'
            : 'Complete Bot Protection above first to unlock Google or Email registration.'
        }
      />

      <View className="flex-row items-center gap-3 pt-1">
        <View className="h-[1px] flex-1 bg-border" />
        <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
          or register with email &amp; password
        </Text>
        <View className="h-[1px] flex-1 bg-border" />
      </View>
    </View>
  );

  const personalDetailsSection = (
    <View className="gap-3">
      <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
        Personal Details
      </Text>

      <View
        className={`rounded-2xl border bg-surface-input px-4 py-3 ${
          focusedField === 'fullName' ? 'border-primary' : 'border-transparent'
        } ${isBusy ? 'opacity-70' : ''}`}
      >
        <Text className="text-xs font-semibold text-primary">Full name</Text>
        <TextInput
          value={fullName}
          onChangeText={setFullName}
          placeholder="Juan Dela Cruz"
          placeholderTextColor={colors.inkSubtle}
          autoCapitalize="words"
          autoComplete="name"
          maxLength={120}
          editable={!isBusy}
          onFocus={() => setFocusedField('fullName')}
          onBlur={() => setFocusedField(null)}
          className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
          accessibilityLabel="Full name"
        />
      </View>

      <View
        className={`rounded-2xl border bg-surface-input px-4 py-3 ${
          focusedField === 'email' ? 'border-primary' : 'border-transparent'
        } ${isBusy ? 'opacity-70' : ''}`}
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
          editable={!isBusy}
          onFocus={() => setFocusedField('email')}
          onBlur={() => setFocusedField(null)}
          className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
          accessibilityLabel="Email address"
        />
      </View>

      <View className="gap-1">
        <View
          className={`rounded-2xl border bg-surface-input px-4 py-3 ${
            focusedField === 'contact' ? 'border-primary' : 'border-transparent'
          } ${isBusy ? 'opacity-70' : ''}`}
        >
          <Text className="text-xs font-semibold text-primary">Contact number</Text>
          <TextInput
            value={contactNumber}
            onChangeText={(value) => setContactNumber(sanitizePhoneInput(value))}
            placeholder="09178246109"
            placeholderTextColor={colors.inkSubtle}
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={13}
            editable={!isBusy}
            onFocus={() => setFocusedField('contact')}
            onBlur={() => setFocusedField(null)}
            className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
            accessibilityLabel="Contact number"
          />
        </View>
        <Text className="px-1 text-xs text-ink-subtle">
          Digits and optional leading + only (e.g. 09178246109 or +639178246109)
        </Text>
      </View>
    </View>
  );

  const securitySection = (
    <View className="gap-3">
      <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
        Account Security
      </Text>

      <View
        className={`flex-row items-center rounded-2xl border bg-surface-input px-4 py-3 ${
          focusedField === 'password' ? 'border-primary' : 'border-transparent'
        } ${isBusy ? 'opacity-70' : ''}`}
      >
        <View className="flex-1">
          <Text className="text-xs font-semibold text-primary">Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="At least 8 characters"
            placeholderTextColor={colors.inkSubtle}
            secureTextEntry={passwordHidden}
            autoCapitalize="none"
            autoComplete="new-password"
            editable={!isBusy}
            onFocus={() => setFocusedField('password')}
            onBlur={() => setFocusedField(null)}
            className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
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

      <View
        className={`flex-row items-center rounded-2xl border bg-surface-input px-4 py-3 ${
          focusedField === 'confirmPassword' ? 'border-primary' : 'border-transparent'
        } ${isBusy ? 'opacity-70' : ''}`}
      >
        <View className="flex-1">
          <Text className="text-xs font-semibold text-primary">Confirm password</Text>
          <TextInput
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Re-enter your password"
            placeholderTextColor={colors.inkSubtle}
            secureTextEntry={confirmHidden}
            autoCapitalize="none"
            autoComplete="new-password"
            editable={!isBusy}
            onFocus={() => setFocusedField('confirmPassword')}
            onBlur={() => setFocusedField(null)}
            className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
            accessibilityLabel="Confirm password"
          />
        </View>
        <Pressable
          onPress={() => setConfirmHidden((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={confirmHidden ? 'Show password' : 'Hide password'}
          hitSlop={10}
          className="ml-2 p-1"
        >
          <MaterialIcons
            name={confirmHidden ? 'visibility-off' : 'visibility'}
            size={22}
            color={colors.inkMuted}
          />
        </Pressable>
      </View>
    </View>
  );

  const privacyTermsSection = (
    <View className="gap-3">
      <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
        Privacy &amp; Terms
      </Text>

      <View className="flex-row items-start gap-3 rounded-2xl bg-surface-input p-4">
        <Pressable
          onPress={() => setPrivacyConsentAccepted((prev) => !prev)}
          disabled={isBusy}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: privacyConsentAccepted }}
          accessibilityLabel="I consent to the processing of my personal data under RA 10173"
          hitSlop={6}
        >
          <MaterialIcons
            name={privacyConsentAccepted ? 'check-box' : 'check-box-outline-blank'}
            size={22}
            color={privacyConsentAccepted ? colors.primary : colors.inkSubtle}
          />
        </Pressable>
        <View className="flex-1 gap-1">
          <Text className="text-xs font-bold text-ink">Data Privacy Consent (RA 10173)</Text>
          <Text className="text-xs leading-5 text-ink-muted">
            I consent to the Barangay Office processing my details and valid IDs solely for document
            fulfillment under the{' '}
            <Text
              onPress={() => setPrivacyModalVisible(true)}
              accessibilityRole="link"
              className="font-bold text-primary underline"
            >
              Privacy Policy
            </Text>
            . Files are stored privately and purged 30 days after completion or rejection.
          </Text>
        </View>
      </View>

      <View className="flex-row items-start gap-3 rounded-2xl bg-surface-input p-4">
        <Pressable
          onPress={() => setTermsAccepted((prev) => !prev)}
          disabled={isBusy}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: termsAccepted }}
          accessibilityLabel="I agree to the DocuDash Terms and Conditions"
          hitSlop={6}
        >
          <MaterialIcons
            name={termsAccepted ? 'check-box' : 'check-box-outline-blank'}
            size={22}
            color={termsAccepted ? colors.primary : colors.inkSubtle}
          />
        </Pressable>
        <Text className="flex-1 text-xs font-medium leading-5 text-ink">
          I have read and agree to the{' '}
          <Text
            onPress={() => setTermsModalVisible(true)}
            accessibilityRole="link"
            className="font-bold text-primary underline"
          >
            Terms &amp; Conditions
          </Text>{' '}
          governing DocuDash barangay document pre-processing and counter pickup.
        </Text>
      </View>
    </View>
  );

  const summaryPreview = (
    <View className="gap-1.5 rounded-2xl border border-border bg-surface-muted px-4 py-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
          Account Summary
        </Text>
        <Pressable onPress={() => goToStep(0)} disabled={isBusy} hitSlop={8}>
          <Text className="text-xs font-bold text-primary">Edit Details</Text>
        </Pressable>
      </View>
      <Text className="text-sm font-bold text-ink" numberOfLines={1}>
        {fullName.trim() || 'Resident'} · {email.trim() || 'No email'}
      </Text>
      <Text className="text-xs text-ink-muted" numberOfLines={1}>
        {addressValue.manualAddressMode
          ? addressValue.manualAddress.trim() || 'Manual barangay address'
          : [addressValue.barangay?.name, addressValue.city?.name, addressValue.province?.name]
              .filter(Boolean)
              .join(', ') || 'Selected Philippine address'}
      </Text>
    </View>
  );

  const nextRegisterStep = REGISTER_STEPS[currentStep + 1];

  const activeStepContent = (
    <StepTransitionView
      stepKey={REGISTER_STEPS[currentStep]?.key ?? String(currentStep)}
      direction={stepDirection}
    >
      <View className="gap-5">
        {currentStep === 0 ? (
          <>
            {verificationSection}
            {personalDetailsSection}
          </>
        ) : null}

        {currentStep === 1 ? (
          <PhilippineAddressFields
            value={addressValue}
            onChange={setAddressValue}
            disabled={isBusy}
          />
        ) : null}

        {currentStep === 2 ? (
          <>
            {summaryPreview}
            {securitySection}
            {privacyTermsSection}
            {requiresBotProtection && !botVerification ? (
              <BotProtectionField
                key={`step3-${botResetKey}`}
                disabled={isBusy || Boolean(configError)}
                verifiedToken={null}
                expiresAt={null}
                onVerified={setBotVerification}
                onReset={handleResetBotCheck}
              />
            ) : null}
          </>
        ) : null}
      </View>
    </StepTransitionView>
  );

  const stepNavigationSection = (
    <View className="gap-4 pt-1">
      {errorMessage ? (
        <Banner
          tone="error"
          message={errorMessage}
          actionLabel={errorCode === 'email_already_registered' ? 'Go to Sign In' : undefined}
          onAction={
            errorCode === 'email_already_registered'
              ? () => router.replace('/(auth)/login')
              : undefined
          }
        />
      ) : null}

      <View className="flex-row items-center gap-3">
        {currentStep > 0 ? (
          <ScalePressable
            onPress={handlePrevStep}
            disabled={isBusy}
            pressedScale={0.96}
            accessibilityRole="button"
            accessibilityLabel="Previous step"
            className="min-h-[54px] flex-row items-center justify-center gap-1.5 rounded-full border border-border-strong bg-surface px-5"
          >
            <MaterialIcons name="arrow-back" size={18} color={colors.ink} />
            <Text className="text-sm font-bold text-ink">Back</Text>
          </ScalePressable>
        ) : null}

        {currentStep < REGISTER_STEPS.length - 1 ? (
          <ScalePressable
            onPress={handleNextStep}
            disabled={Boolean(configError) || isBusy}
            pressedScale={0.97}
            containerStyle={{ flex: 1 }}
            accessibilityRole="button"
            accessibilityLabel={`Next: ${nextRegisterStep?.label ?? 'Continue'}`}
            className={`min-h-[54px] w-full flex-row items-center justify-center gap-2 rounded-full bg-primary px-6 ${
              configError ? 'opacity-45' : ''
            }`}
          >
            <Text className="text-base font-bold text-white">
              Next: {nextRegisterStep?.shortLabel ?? 'Continue'}
            </Text>
            <MaterialIcons name="arrow-forward" size={18} color="#FFFFFF" />
          </ScalePressable>
        ) : (
          <ScalePressable
            onPress={() => void handleSubmit()}
            disabled={Boolean(configError) || isBusy}
            pressedScale={0.97}
            containerStyle={{ flex: 1 }}
            accessibilityRole="button"
            accessibilityLabel="Create Account"
            accessibilityState={{
              disabled: Boolean(configError) || isBusy,
              busy: submitting,
            }}
            className={`min-h-[54px] w-full flex-row items-center justify-center gap-2 rounded-full bg-primary px-6 ${
              configError ? 'opacity-45' : ''
            }`}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text className="text-base font-bold text-white">Create Account</Text>
            )}
          </ScalePressable>
        )}
      </View>

      <View className="flex-row items-center justify-center gap-1.5">
        <Text className="text-sm text-ink-muted">Already have an account?</Text>
        <Link href="/(auth)/login" asChild>
          <Pressable hitSlop={8}>
            <Text className="text-sm font-semibold text-primary">Sign in</Text>
          </Pressable>
        </Link>
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-surface-muted"
      style={glassCanvasStyle}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {isDesktop ? (
        <View className="flex-1 bg-surface-muted">
          <DesktopAuthTopBar activeRoute="register" />
          <ScrollView
            ref={scrollRef}
            className="flex-1"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: 32,
              paddingVertical: 32,
              paddingBottom: insets.bottom + 40,
            }}
          >
            <View className="mx-auto w-full max-w-2xl">
              <FadeSlideIn>
                <GlassSurface intensity="prominent" borderRadius={24} style={{ padding: 32 }}>
                {confirmationView ? (
                  <View className="mx-auto w-full max-w-md">{confirmationView}</View>
                ) : (
                  <View className="gap-6">
                    <View className="flex-row items-center justify-between gap-4 border-b border-border pb-5">
                      <View className="flex-1 gap-1">
                        <Text className="text-2xl font-extrabold tracking-tight text-ink">
                          Create Resident Account
                        </Text>
                        <Text className="text-sm text-ink-muted">
                          Complete 3 quick steps to register your barangay resident account.
                        </Text>
                      </View>
                      <Image
                        source={logoSource}
                        resizeMode="contain"
                        style={{ width: 48, height: 48, borderRadius: 12 }}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                      />
                    </View>

                    {configError ? <Banner tone="warning" message={configError} /> : null}

                    <StepProgressBar
                      steps={REGISTER_STEPS}
                      currentStep={currentStep}
                      highestReachedStep={highestReachedStep}
                      onStepPress={(idx) => goToStep(idx)}
                      compact
                    />

                    {activeStepContent}

                    {stepNavigationSection}
                  </View>
                )}
                </GlassSurface>
              </FadeSlideIn>
            </View>
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          className="flex-1 bg-surface-muted"
          style={glassCanvasStyle}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: insets.top + 14,
            paddingBottom: insets.bottom + 28,
            paddingHorizontal: 24,
          }}
        >
          <View className="mx-auto w-full max-w-md flex-1 justify-between gap-5">
            {/* Minimal top bar */}
            <View className="flex-row items-center justify-between gap-2">
              <Pressable
                onPress={() => (currentStep > 0 ? handlePrevStep() : router.replace('/(auth)'))}
                accessibilityRole="button"
                accessibilityLabel={currentStep > 0 ? 'Previous registration step' : 'Back to home'}
                hitSlop={8}
                className="flex-row items-center gap-1.5 rounded-full py-1.5 pr-2"
              >
                <MaterialIcons name="arrow-back" size={20} color={colors.inkMuted} />
                <Text className="text-sm font-medium text-ink-muted">Back</Text>
              </Pressable>

              <SettingsButton compact />
            </View>

            {confirmationView ?? (
              <View className="flex-1 justify-between gap-5">
                <View className="gap-5">
                  {/* Centered Brand Header */}
                  <View className="items-center gap-2.5 pt-1">
                    <Image
                      source={logoSource}
                      resizeMode="contain"
                      style={{ width: 52, height: 52, borderRadius: 14 }}
                      accessibilityElementsHidden
                      importantForAccessibility="no"
                    />
                    <View className="items-center gap-0.5">
                      <Text className="text-2xl font-extrabold tracking-tight text-ink">
                        Create Account
                      </Text>
                      <Text className="text-center text-sm text-ink-muted">
                        Register in 3 easy steps to request barangay documents online.
                      </Text>
                    </View>
                  </View>

                  {configError ? <Banner tone="warning" message={configError} /> : null}

                  <StepProgressBar
                    steps={REGISTER_STEPS}
                    currentStep={currentStep}
                    highestReachedStep={highestReachedStep}
                    onStepPress={(idx) => goToStep(idx)}
                    compact
                  />

                  {activeStepContent}
                </View>

                {/* Bottom CTA zone */}
                {stepNavigationSection}
              </View>
            )}
          </View>
        </ScrollView>
      )}

      <PrivacyPolicyModal
        visible={privacyModalVisible}
        onClose={() => setPrivacyModalVisible(false)}
        onAccept={() => {
          setPrivacyConsentAccepted(true);
          setPrivacyModalVisible(false);
        }}
        showAcceptButton
      />

      <TermsModal
        visible={termsModalVisible}
        onClose={() => setTermsModalVisible(false)}
        onAccept={() => {
          setTermsAccepted(true);
          setTermsModalVisible(false);
        }}
        showAcceptButton
      />
    </KeyboardAvoidingView>
  );
}
