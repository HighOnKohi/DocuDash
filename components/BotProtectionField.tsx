import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { TurnstileWidget } from '@/components/TurnstileWidget';
import { useTheme } from '@/contexts/ThemeContext';
import { getTurnstileSiteKey, verifyBotChallenge } from '@/services/botProtectionService';
import { toServiceError } from '@/services/supabase';
import type { BotVerifyResponse } from '@/types/database';

interface BotProtectionFieldProps {
  disabled?: boolean;
  verifiedToken: string | null;
  expiresAt: string | null;
  onVerified: (result: BotVerifyResponse) => void;
  onReset: () => void;
}

/**
 * Cloudflare Turnstile bot protection card for Sign In and Sign Up across Web,
 * Android, and iOS. Verified tokens are validated server-side via `/api/bot-challenge`.
 */
export function BotProtectionField({
  disabled = false,
  verifiedToken,
  expiresAt,
  onVerified,
  onReset,
}: BotProtectionFieldProps) {
  const { colors, isDark } = useTheme();
  const siteKey = getTurnstileSiteKey();

  const [honeypot, setHoneypot] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);

  const isVerified = Boolean(verifiedToken);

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
      setErrorMessage('Verification expired. Please verify again to continue.');
      setTurnstileKey((k) => k + 1);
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
      setErrorMessage(
        toServiceError(error, 'Cloudflare Turnstile verification failed. Please retry.').message
      );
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

  function handleTurnstileError(message: string) {
    setErrorMessage(message);
  }

  function handleRetryTurnstile() {
    setErrorMessage(null);
    setTurnstileKey((k) => k + 1);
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
                Verified by Cloudflare Turnstile. You may now proceed.
              </Text>
            </View>
          </View>
          <Pressable
            onPress={() => {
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
      ) : !siteKey ? (
        <View className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 dark:border-red-800 dark:bg-red-950/50">
          <Text className="text-xs font-medium text-red-700 dark:text-red-300">
            Cloudflare Turnstile is not configured (missing EXPO_PUBLIC_TURNSTILE_SITE_KEY).
          </Text>
        </View>
      ) : (
        <View className="mt-3 gap-2.5">
          <TurnstileWidget
            key={turnstileKey}
            siteKey={siteKey}
            theme={isDark ? 'dark' : 'light'}
            disabled={disabled || verifying}
            onToken={(token) => void handleTurnstileToken(token)}
            onExpired={handleTurnstileExpired}
            onError={handleTurnstileError}
          />
          {verifying ? (
            <View className="flex-row items-center gap-2 px-1">
              <ActivityIndicator size="small" color={colors.primary} />
              <Text className="text-xs text-ink-muted">
                Verifying Cloudflare Turnstile...
              </Text>
            </View>
          ) : null}
          {errorMessage ? (
            <View className="flex-row items-center justify-between gap-2 px-1">
              <Text className="flex-1 text-xs font-medium text-red-700 dark:text-red-300">
                {errorMessage}
              </Text>
              <Pressable
                onPress={handleRetryTurnstile}
                disabled={disabled || verifying}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Retry Cloudflare Turnstile"
              >
                <Text className="text-xs font-semibold text-primary">Retry</Text>
              </Pressable>
            </View>
          ) : null}
          <Text className="px-1 text-[11px] text-ink-subtle">
            Protected by Cloudflare Turnstile
          </Text>
        </View>
      )}
    </View>
  );
}
