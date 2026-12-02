import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logoSource from '@/assets/images/logo.png';
import { useGlassCanvasStyle } from '@/components/GlassSurface';
import { FadeSlideIn, MOTION_DURATION, ScalePressable } from '@/components/MotionPrimitives';
import {
  INITIAL_PHILIPPINE_ADDRESS_VALUE,
  PhilippineAddressFields,
  type PhilippineAddressValue,
  validateAndResolvePhilippineAddress,
} from '@/components/PhilippineAddressFields';
import { PrivacyPolicyModal } from '@/components/PrivacyPolicyModal';
import { SettingsButton } from '@/components/SettingsModal';
import { Banner } from '@/components/StateView';
import { TermsModal } from '@/components/TermsModal';
import { sanitizePhoneInput, validatePhilippinePhoneNumber } from '@/constants/phone';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { getOAuthUserSummary, setInitialAccountPassword } from '@/services/authService';
import { toServiceError } from '@/services/supabase';

/**
 * Mandatory resident registration completion screen shown right after a user
 * signs up for the first time with Google OAuth. Enforces full name,
 * Philippine contact number, PSGC barangay address, and explicit RA 10173 consent.
 */
export default function CompleteProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, completeOAuthOnboarding, signOut } = useAuth();
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();

  const summary = getOAuthUserSummary(user);

  const [fullName, setFullName] = useState(() => summary.suggestedFullName);
  const [contactNumber, setContactNumber] = useState('');
  const [addressValue, setAddressValue] = useState<PhilippineAddressValue>(
    INITIAL_PHILIPPINE_ADDRESS_VALUE
  );

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordHidden, setPasswordHidden] = useState(true);
  const [confirmHidden, setConfirmHidden] = useState(true);

  const [privacyConsentAccepted, setPrivacyConsentAccepted] = useState(false);
  const [privacyModalVisible, setPrivacyModalVisible] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsModalVisible, setTermsModalVisible] = useState(false);

  const [focusedField, setFocusedField] = useState<
    'fullName' | 'contact' | 'password' | 'confirmPassword' | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit() {
    setErrorMessage(null);

    if (fullName.trim().length < 2) {
      setErrorMessage('Please enter your full name (at least 2 characters).');
      return;
    }

    const phoneCheck = validatePhilippinePhoneNumber(contactNumber);
    if (!phoneCheck.ok) {
      setErrorMessage(phoneCheck.error);
      return;
    }

    const resolvedAddress = validateAndResolvePhilippineAddress(addressValue);
    if (!resolvedAddress.ok) {
      setErrorMessage(resolvedAddress.error);
      return;
    }

    if (password || confirmPassword) {
      if (password.length < 8) {
        setErrorMessage('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match.');
        return;
      }
    }

    if (!privacyConsentAccepted) {
      setErrorMessage(
        'You must agree to the Data Privacy Act (RA 10173) consent notice to finish registration.'
      );
      return;
    }

    if (!termsAccepted) {
      setErrorMessage('You must agree to the Terms & Conditions to finish registration.');
      return;
    }

    setSubmitting(true);
    try {
      if (password) {
        await setInitialAccountPassword(password);
      }

      await completeOAuthOnboarding({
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
      // AuthContext sets `profile` and Stack.Protected routes straight into /(resident)/(tabs).
    } catch (error) {
      setErrorMessage(toServiceError(error, 'Unable to save your resident details.').message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitchAccount() {
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      setSigningOut(false);
    }
  }

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-surface-muted"
      style={glassCanvasStyle}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 14,
          paddingBottom: insets.bottom + 28,
          paddingHorizontal: 24,
        }}
      >
        <View className="mx-auto w-full max-w-md flex-1 justify-between gap-6">
          {/* Top bar */}
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-1.5 rounded-full bg-surface-input px-3 py-1.5">
              <MaterialIcons name="verified-user" size={16} color={colors.primary} />
              <Text className="text-xs font-semibold text-primary">
                Signed in with {summary.providerLabel}
              </Text>
            </View>

            <SettingsButton compact />
          </View>

          {/* Header & Form */}
          <FadeSlideIn duration={MOTION_DURATION.enter} className="gap-6">
          <View className="items-center gap-2.5 pt-1">
            <Image
              source={logoSource}
              resizeMode="contain"
              style={{ width: 56, height: 56, borderRadius: 14 }}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <View className="items-center gap-1">
              <Text className="text-center text-2xl font-extrabold tracking-tight text-ink">
                Complete Your Details
              </Text>
              <Text className="text-center text-sm text-ink-muted">
                One last step so your Barangay Office can verify and release your documents.
              </Text>
            </View>
          </View>

          <Banner
            tone="info"
            message="Your social login verified your identity. Enter your resident details, barangay address, and RA 10173 consent below to activate your account."
          />

          <View className="gap-6">
            {/* 1. Personal Details */}
            <View className="gap-3">
              <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                Personal Details
              </Text>

              {summary.email ? (
                <View className="rounded-2xl border border-border bg-surface-muted px-4 py-3">
                  <Text className="text-xs font-semibold text-ink-muted">
                    Verified {summary.providerLabel} Email
                  </Text>
                  <Text className="mt-1 text-base font-medium text-ink">{summary.email}</Text>
                </View>
              ) : null}

              <View
                className={`rounded-2xl border bg-surface-input px-4 py-3 ${
                  focusedField === 'fullName' ? 'border-primary' : 'border-transparent'
                } ${submitting ? 'opacity-70' : ''}`}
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
                  editable={!submitting}
                  onFocus={() => setFocusedField('fullName')}
                  onBlur={() => setFocusedField(null)}
                  className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
                  accessibilityLabel="Full name"
                />
              </View>

              <View className="gap-1">
                <View
                  className={`rounded-2xl border bg-surface-input px-4 py-3 ${
                    focusedField === 'contact' ? 'border-primary' : 'border-transparent'
                  } ${submitting ? 'opacity-70' : ''}`}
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
                    editable={!submitting}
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

            {/* 2. Philippine Address */}
            <PhilippineAddressFields
              value={addressValue}
              onChange={setAddressValue}
              disabled={submitting}
            />

            {/* 3. Account Password (Optional) */}
            <View className="gap-3">
              <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                Account Password (Optional)
              </Text>
              <Text className="text-xs leading-5 text-ink-muted">
                Optional — create a separate DocuDash password if you also want to sign in with
                email &amp; password (do not enter your Google password). You can skip this and set
                one anytime in Settings.
              </Text>

              <View
                className={`flex-row items-center rounded-2xl border bg-surface-input px-4 py-3 ${
                  focusedField === 'password' ? 'border-primary' : 'border-transparent'
                } ${submitting ? 'opacity-70' : ''}`}
              >
                <View className="flex-1">
                  <Text className="text-xs font-semibold text-primary">
                    Password (min. 8 characters)
                  </Text>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Leave blank to use Google only"
                    placeholderTextColor={colors.inkSubtle}
                    secureTextEntry={passwordHidden}
                    autoCapitalize="none"
                    autoComplete="new-password"
                    editable={!submitting}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField(null)}
                    className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
                    accessibilityLabel="Optional account password"
                  />
                </View>
                <Pressable
                  onPress={() => setPasswordHidden((prev) => !prev)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={passwordHidden ? 'Show password' : 'Hide password'}
                  className="p-1"
                >
                  <MaterialIcons
                    name={passwordHidden ? 'visibility-off' : 'visibility'}
                    size={22}
                    color={colors.inkMuted}
                  />
                </Pressable>
              </View>

              {password.length > 0 ? (
                <View
                  className={`flex-row items-center rounded-2xl border bg-surface-input px-4 py-3 ${
                    focusedField === 'confirmPassword' ? 'border-primary' : 'border-transparent'
                  } ${submitting ? 'opacity-70' : ''}`}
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
                      editable={!submitting}
                      onFocus={() => setFocusedField('confirmPassword')}
                      onBlur={() => setFocusedField(null)}
                      className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
                      accessibilityLabel="Confirm optional account password"
                    />
                  </View>
                  <Pressable
                    onPress={() => setConfirmHidden((prev) => !prev)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={confirmHidden ? 'Show confirm password' : 'Hide confirm password'}
                    className="p-1"
                  >
                    <MaterialIcons
                      name={confirmHidden ? 'visibility-off' : 'visibility'}
                      size={22}
                      color={colors.inkMuted}
                    />
                  </Pressable>
                </View>
              ) : null}
            </View>

            {/* 4. Privacy & Terms */}
            <View className="gap-3">
              <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                Privacy &amp; Terms
              </Text>

              <View className="flex-row items-start gap-3 rounded-2xl bg-surface-input p-4">
                <Pressable
                  onPress={() => setPrivacyConsentAccepted((prev) => !prev)}
                  disabled={submitting}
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
                  <Text className="text-xs font-bold text-ink">
                    Data Privacy Consent (RA 10173)
                  </Text>
                  <Text className="text-xs leading-5 text-ink-muted">
                    I consent to the Barangay Office processing my details and valid IDs solely for
                    document fulfillment under the{' '}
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
                  disabled={submitting}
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
          </View>

          {/* Bottom CTA */}
          <View className="gap-4 pt-2">
            {errorMessage ? <Banner tone="error" message={errorMessage} /> : null}

            <ScalePressable
              onPress={() => void handleSubmit()}
              disabled={submitting || signingOut}
              pressedScale={0.97}
              containerStyle={{ width: '100%' }}
              accessibilityRole="button"
              accessibilityLabel="Complete Registration"
              accessibilityState={{ disabled: submitting || signingOut, busy: submitting }}
              className="min-h-[54px] w-full flex-row items-center justify-center gap-2 rounded-full bg-primary px-6"
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text className="text-base font-bold text-white">Complete Registration</Text>
              )}
            </ScalePressable>

            <Pressable
              onPress={() => void handleSwitchAccount()}
              disabled={submitting || signingOut}
              accessibilityRole="button"
              accessibilityLabel="Sign out and use a different account"
              hitSlop={8}
              className="py-1"
            >
              <Text className="text-center text-sm font-semibold text-ink-muted">
                {signingOut ? 'Signing out...' : 'Sign out and use a different account'}
              </Text>
            </Pressable>
          </View>
          </FadeSlideIn>
        </View>
      </ScrollView>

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
