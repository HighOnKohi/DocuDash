import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { useTheme } from '@/contexts/ThemeContext';
import { openNativeTurnstileSession } from '@/services/botProtectionService';
import { toServiceError } from '@/services/supabase';

export interface TurnstileWidgetProps {
  siteKey: string;
  theme: 'light' | 'dark';
  disabled?: boolean;
  onToken: (token: string) => void;
  onExpired: () => void;
  onError: (message: string, errorCode?: string) => void;
}

/**
 * Native (Android / iOS) Cloudflare Turnstile trigger card that opens
 * DocuDash's hosted Turnstile challenge in the system browser sheet.
 */
export function TurnstileWidget({
  siteKey,
  theme,
  disabled = false,
  onToken,
  onError,
}: TurnstileWidgetProps) {
  const { colors } = useTheme();
  const [opening, setOpening] = useState(false);

  async function handleOpenTurnstile() {
    if (disabled || opening) return;

    if (!siteKey.trim()) {
      onError('Cloudflare Turnstile is not configured (missing EXPO_PUBLIC_TURNSTILE_SITE_KEY).');
      return;
    }

    setOpening(true);
    try {
      const token = await openNativeTurnstileSession(theme);
      if (token) {
        onToken(token);
      }
    } catch (error) {
      onError(toServiceError(error, 'Unable to open Cloudflare Turnstile check.').message);
    } finally {
      setOpening(false);
    }
  }

  return (
    <Pressable
      onPress={() => void handleOpenTurnstile()}
      disabled={disabled || opening}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: false, busy: opening }}
      accessibilityLabel="Verify with Cloudflare Turnstile"
      className={`flex-row items-center justify-between rounded-xl border border-border-strong bg-surface px-3.5 py-3 ${
        disabled || opening ? 'opacity-60' : ''
      }`}
      style={({ pressed }) =>
        pressed && !disabled && !opening ? { opacity: 0.85 } : undefined
      }
    >
      <View className="flex-1 flex-row items-center gap-3">
        {opening ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <MaterialIcons name="check-box-outline-blank" size={24} color={colors.primary} />
        )}
        <View className="flex-1">
          <Text className="text-sm font-semibold text-ink">
            {opening ? 'Opening Cloudflare Turnstile...' : 'I am not a robot'}
          </Text>
          <Text className="text-xs text-ink-muted">
            Tap to verify with Cloudflare Turnstile
          </Text>
        </View>
      </View>
      <MaterialIcons name="shield" size={20} color={colors.inkSubtle} />
    </Pressable>
  );
}
