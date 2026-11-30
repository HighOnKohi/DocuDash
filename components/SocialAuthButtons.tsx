import { useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { GlassSurface } from '@/components/GlassSurface';
import { ScalePressable } from '@/components/MotionPrimitives';
import { useTheme } from '@/contexts/ThemeContext';
import type { OAuthProvider } from '@/types/database';

import { GoogleWebSignInButton, isWebGoogleGisConfigured } from './GoogleWebSignInButton';

function GoogleMark() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <Path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <Path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <Path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </Svg>
  );
}

interface SocialAuthButtonsProps {
  mode: 'signin' | 'signup';
  disabled?: boolean;
  loadingProvider: OAuthProvider | null;
  onPressProvider: (provider: OAuthProvider) => void;
  enableWebGis?: boolean;
  onGoogleIdToken?: (idToken: string, nonce?: string) => void;
  onGoogleError?: (message: string) => void;
  helperText?: string;
}

/**
 * Google OAuth trigger button shared by Sign In and Create Account screens.
 * Uses Google Identity Services (`signInWithIdToken`) on Web when configured
 * so Google prompts display DocuDash's own domain instead of `*.supabase.co`.
 */
export function SocialAuthButtons({
  mode,
  disabled = false,
  loadingProvider,
  onPressProvider,
  enableWebGis = false,
  onGoogleIdToken,
  onGoogleError,
  helperText,
}: SocialAuthButtonsProps) {
  const { colors } = useTheme();
  const [gisUnavailable, setGisUnavailable] = useState(false);
  const isBusy = loadingProvider !== null;
  const verb = mode === 'signup' ? 'Sign up' : 'Continue';
  const showWebGis =
    Platform.OS === 'web' &&
    enableWebGis &&
    Boolean(onGoogleIdToken) &&
    isWebGoogleGisConfigured() &&
    !gisUnavailable &&
    !disabled &&
    !isBusy;

  return (
    <View className="gap-2.5">
      {showWebGis && onGoogleIdToken ? (
        <GoogleWebSignInButton
          mode={mode}
          onCredential={onGoogleIdToken}
          onError={onGoogleError}
          onUnavailable={() => setGisUnavailable(true)}
        />
      ) : (
        <ScalePressable
          onPress={() => onPressProvider('google')}
          disabled={disabled || isBusy}
          pressedScale={0.98}
          containerStyle={{ width: '100%' }}
          accessibilityRole="button"
          accessibilityLabel={`${verb} with Google`}
          accessibilityState={{ disabled: disabled || isBusy, busy: loadingProvider === 'google' }}
          className={disabled || isBusy ? 'w-full opacity-55' : 'w-full'}
        >
          <GlassSurface
            intensity="subtle"
            interactive={!disabled && !isBusy}
            borderRadius={9999}
            style={{ width: '100%' }}
          >
            <View className="min-h-[50px] w-full flex-row items-center justify-center gap-3 px-5">
              {loadingProvider === 'google' ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <GoogleMark />
              )}
              <Text className="text-sm font-bold text-ink">{verb} with Google</Text>
            </View>
          </GlassSurface>
        </ScalePressable>
      )}

      {helperText ? (
        <Text className="px-1 text-center text-xs leading-4 text-ink-muted">{helperText}</Text>
      ) : null}
    </View>
  );
}
