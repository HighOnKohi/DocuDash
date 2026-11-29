import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, TextInput, View } from 'react-native';

import { TurnstileWidget } from '@/components/TurnstileWidget';
import { useTheme } from '@/contexts/ThemeContext';
import { fetchBotChallenge, verifyBotChallenge } from '@/services/botProtectionService';
import { toServiceError } from '@/services/supabase';
import type { BotChallengeResponse, BotVerifyResponse } from '@/types/database';

const TURNSTILE_SITE_KEY = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? '';

interface BotProtectionFieldProps {
  disabled?: boolean;
  verifiedToken: string | null;
  expiresAt: string | null;
  onVerified: (result: BotVerifyResponse) => void;
  onReset: () => void;
}

/**
 * Cross-platform server-verified "I am not a robot" challenge card for Web,
 * Android, and iOS authentication screens.
 *
 * On Web, renders the live Cloudflare Turnstile widget when
 * `EXPO_PUBLIC_TURNSTILE_SITE_KEY` is set (and validates tokens through
 * `/api/bot-challenge`). Automatically falls back to the built-in HMAC-SHA256
 * server challenge on Android/iOS or when Turnstile is unconfigured/blocked.
 */
export function BotProtectionField({
  disabled = false,
  verifiedToken,
  expiresAt,
  onVerified,
  onReset,
}: BotProtectionFieldProps) {
  const { colors, isDark } = useTheme();

  const [challenge, setChallenge] = useState<BotChallengeResponse | null>(null);
  const [answer, setAnswer] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [loadingChallenge, setLoadingChallenge] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [fallbackToChallenge, setFallbackToChallenge] = useState(false);

  const isVerified = Boolean(verifiedToken);
  const useTurnstile =
    Platform.OS === 'web' && Boolean(TURNSTILE_SITE_KEY) && !fallbackToChallenge;

  // Automatically expire verification state once the signed proof token expires.
  useEffect(() => {
    if (!verifiedToken || !expiresAt) {
      return;
    }

    const expiresMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresMs)) {
      return;
    }

    const remainingMs = Math.max(0, expiresMs - Date.now());
    const timer = setTimeout(() => {
      setChallenge(null);
      setAnswer('');
      setErrorMessage('Verification expired. Please verify again to continue.');
      onReset();
    }, remainingMs);

    return () => {
      clearTimeout(timer);
    };
  }, [verifiedToken, expiresAt, onReset]);

  async function handleTurnstileToken(token: string) {
    if (disabled || verifying) {
      return;
    }

    setErrorMessage(null);
    setVerifying(true);
    try {
      const verified = await verifyBotChallenge({
        turnstileToken: token,
        honeypot,
      });
      onVerified(verified);
    } catch (error) {
      const mapped = toServiceError(error, 'Turnstile verification failed. Please retry.');
      if (
        mapped.code === 'turnstile_not_configured' ||
        mapped.code === 'turnstile_misconfigured'
      ) {
        setFallbackToChallenge(true);
        setErrorMessage(null);
        setVerifying(false);
        void loadFreshChallenge(
          'Cloudflare Turnstile is not enabled on this server yet. Switched to the built-in security check.'
        );
        return;
      }
      setErrorMessage(mapped.message);
      setTurnstileKey((k) => k + 1);
    } finally {
      setVerifying(false);
    }
  }

  function handleTurnstileExpired() {
    setErrorMessage('Verification expired. Please confirm again below.');
    setTurnstileKey((k) => k + 1);
    onReset();
  }

  function handleTurnstileError(message: string, errorCode?: string) {
    if (errorCode === '110200' || errorCode === '110100') {
      setFallbackToChallenge(true);
      setFallbackNotice(message);
      void loadFreshChallenge();
      return;
    }
    setErrorMessage(message);
  }

  async function loadFreshChallenge(preserveNotice?: string | null) {
    setErrorMessage(null);
    if (preserveNotice !== undefined) {
      setFallbackNotice(preserveNotice);
    }
    setAnswer('');
    setLoadingChallenge(true);
    try {
      const next = await fetchBotChallenge();
      setChallenge(next);
    } catch (error) {
      setChallenge(null);
      setErrorMessage(
        toServiceError(
          error,
          'Unable to load human verification right now. Please check your connection.'
        ).message
      );
    } finally {
      setLoadingChallenge(false);
    }
  }

  async function handleStartChallenge() {
    if (disabled || loadingChallenge || verifying || isVerified) {
      return;
    }
    await loadFreshChallenge();
  }

  async function handleSubmitAnswer() {
    if (!challenge || verifying || disabled) {
      return;
    }

    const trimmed = answer.trim();
    if (!trimmed) {
      setErrorMessage('Please enter your answer to verify.');
      return;
    }

    setErrorMessage(null);
    setVerifying(true);
    try {
      const verified = await verifyBotChallenge({
        token: challenge.token,
        answer: trimmed,
        honeypot,
      });
      setChallenge(null);
      setAnswer('');
      onVerified(verified);
    } catch (error) {
      const mapped = toServiceError(error, 'Verification failed. Please try again.');
      setErrorMessage(mapped.message);
      setVerifying(false);
      // Issue a fresh challenge immediately after any failed attempt.
      void loadFreshChallenge();
      return;
    }
    setVerifying(false);
  }

  return (
    <View className="rounded-2xl border border-border bg-surface-input p-4">
      {/* Off-screen honeypot trap ignored by real users & screen readers */}
      <TextInput
        value={honeypot}
        onChangeText={setHoneypot}
        tabIndex={-1}
        autoComplete="off"
        editable={!disabled}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          position: 'absolute',
          left: -9999,
          width: 1,
          height: 1,
          opacity: 0,
        }}
      />

      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-2">
          <MaterialIcons
            name={isVerified ? 'verified-user' : 'security'}
            size={18}
            color={isVerified ? colors.success : colors.primary}
          />
          <Text className="text-xs font-bold uppercase tracking-wider text-ink">
            Bot Protection
          </Text>
        </View>
        <View
          className={`rounded-full px-2.5 py-0.5 ${
            isVerified ? 'bg-emerald-50 dark:bg-emerald-950/50' : 'bg-surface'
          }`}
        >
          <Text
            className={`text-[11px] font-bold ${
              isVerified ? 'text-emerald-700 dark:text-emerald-300' : 'text-ink-muted'
            }`}
          >
            {isVerified ? 'Human Verified' : 'Required'}
          </Text>
        </View>
      </View>

      {isVerified ? (
        <View className="mt-3 flex-row items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-3">
          <View className="flex-1 flex-row items-center gap-2.5">
            <MaterialIcons name="check-circle" size={22} color={colors.success} />
            <View className="flex-1">
              <Text className="text-sm font-semibold text-ink">I am not a robot</Text>
              <Text className="text-xs text-ink-muted">
                Verification passed. You may now proceed.
              </Text>
            </View>
          </View>
          <Pressable
            onPress={() => {
              setChallenge(null);
              setAnswer('');
              setErrorMessage(null);
              setTurnstileKey((k) => k + 1);
              onReset();
            }}
            disabled={disabled}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Reset human verification"
          >
            <Text className="text-xs font-semibold text-primary">Reset</Text>
          </Pressable>
        </View>
      ) : useTurnstile ? (
        <View className="mt-3 gap-2.5">
          <TurnstileWidget
            key={turnstileKey}
            siteKey={TURNSTILE_SITE_KEY}
            theme={isDark ? 'dark' : 'light'}
            disabled={disabled || verifying}
            onToken={(token) => void handleTurnstileToken(token)}
            onExpired={handleTurnstileExpired}
            onError={handleTurnstileError}
          />
          {verifying ? (
            <View className="flex-row items-center gap-2 px-1">
              <ActivityIndicator size="small" color={colors.primary} />
              <Text className="text-xs text-ink-muted">Confirming verification...</Text>
            </View>
          ) : null}
          {errorMessage ? (
            <Text className="px-1 text-xs font-medium text-red-700 dark:text-red-300">
              {errorMessage}
            </Text>
          ) : null}
          <View className="flex-row items-center justify-between px-1">
            <Text className="text-[11px] text-ink-subtle">Protected by Cloudflare Turnstile</Text>
            <Pressable
              onPress={() => {
                setFallbackToChallenge(true);
                setErrorMessage(null);
                void loadFreshChallenge();
              }}
              disabled={disabled || verifying}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Use built-in security check instead"
            >
              <Text className="text-[11px] font-semibold text-primary">
                Use built-in check instead
              </Text>
            </Pressable>
          </View>
        </View>
      ) : !challenge ? (
        <View className="mt-3 gap-2">
          <Pressable
            onPress={() => void handleStartChallenge()}
            disabled={disabled || loadingChallenge}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: false, busy: loadingChallenge }}
            accessibilityLabel="Verify you are not a robot"
            className={`flex-row items-center justify-between rounded-xl border border-border-strong bg-surface px-3.5 py-3 ${
              disabled ? 'opacity-60' : ''
            }`}
            style={({ pressed }) =>
              pressed && !disabled && !loadingChallenge ? { opacity: 0.85 } : undefined
            }
          >
            <View className="flex-1 flex-row items-center gap-3">
              {loadingChallenge ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <MaterialIcons name="check-box-outline-blank" size={24} color={colors.primary} />
              )}
              <View className="flex-1">
                <Text className="text-sm font-semibold text-ink">
                  {loadingChallenge ? 'Loading security check...' : 'I am not a robot'}
                </Text>
                <Text className="text-xs text-ink-muted">
                  Tap to complete quick human verification
                </Text>
              </View>
            </View>
            <MaterialIcons name="shield" size={20} color={colors.inkSubtle} />
          </Pressable>
          {fallbackNotice ? (
            <Text className="px-1 text-xs leading-4 text-ink-muted">{fallbackNotice}</Text>
          ) : null}
          {errorMessage ? (
            <Text className="px-1 text-xs font-medium text-red-700 dark:text-red-300">
              {errorMessage}
            </Text>
          ) : null}
        </View>
      ) : (
        <View className="mt-3 gap-3 rounded-xl border border-border-strong bg-surface p-3.5">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1 gap-0.5">
              <Text className="text-xs font-semibold text-primary">Security Check</Text>
              <Text className="text-base font-bold text-ink">{challenge.prompt}</Text>
              <Text className="text-xs text-ink-muted">{challenge.hint}</Text>
            </View>
            <Pressable
              onPress={() => void loadFreshChallenge()}
              disabled={disabled || loadingChallenge || verifying}
              accessibilityRole="button"
              accessibilityLabel="Get a different verification prompt"
              hitSlop={8}
              className="rounded-lg bg-surface-input p-2"
            >
              {loadingChallenge ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <MaterialIcons name="refresh" size={18} color={colors.inkMuted} />
              )}
            </Pressable>
          </View>

          <View className="flex-row items-center gap-2">
            <TextInput
              value={answer}
              onChangeText={setAnswer}
              placeholder="Answer"
              placeholderTextColor={colors.inkSubtle}
              keyboardType={challenge.inputMode === 'numeric' ? 'number-pad' : 'default'}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!disabled && !verifying && !loadingChallenge}
              onSubmitEditing={() => void handleSubmitAnswer()}
              returnKeyType="done"
              className="min-h-[42px] flex-1 rounded-xl border border-border-strong bg-surface-input px-3.5 text-base font-semibold text-ink"
              accessibilityLabel="Human verification answer"
            />

            <Pressable
              onPress={() => void handleSubmitAnswer()}
              disabled={disabled || verifying || loadingChallenge || !answer.trim()}
              accessibilityRole="button"
              accessibilityLabel="Verify human check answer"
              className={`min-h-[42px] items-center justify-center rounded-xl bg-primary px-4 ${
                disabled || verifying || loadingChallenge || !answer.trim() ? 'opacity-50' : ''
              }`}
            >
              {verifying ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text className="text-sm font-bold text-white">Verify</Text>
              )}
            </Pressable>
          </View>

          {fallbackNotice ? (
            <Text className="text-xs leading-4 text-ink-muted">{fallbackNotice}</Text>
          ) : null}

          {errorMessage ? (
            <Text className="text-xs font-medium text-red-700 dark:text-red-300">
              {errorMessage}
            </Text>
          ) : null}
        </View>
      )}
    </View>
  );
}
