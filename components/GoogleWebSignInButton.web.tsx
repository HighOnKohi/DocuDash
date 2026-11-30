import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { useTheme } from '@/contexts/ThemeContext';

import type { GoogleWebSignInButtonProps } from './GoogleWebSignInButton';

interface GoogleAccountsIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string; select_by?: string }) => void;
    nonce?: string;
    ux_mode?: 'popup' | 'redirect';
    context?: 'signin' | 'signup' | 'use';
    use_fedcm_for_prompt?: boolean;
    itp_support?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      logo_alignment?: 'left' | 'center';
      width?: number | string;
    }
  ) => void;
  prompt: () => void;
  cancel?: () => void;
}

type GisWindow = Window & {
  google?: {
    accounts?: {
      id?: GoogleAccountsIdApi;
    };
  };
};

const GIS_SCRIPT_ID = 'docudash-google-gsi-script';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

let gisLoadPromise: Promise<GoogleAccountsIdApi> | null = null;

function getGoogleWebClientId(): string {
  return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? '';
}

/**
 * Returns `true` when `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is configured so Web
 * can sign in directly through Google Identity Services (`signInWithIdToken`)
 * instead of redirecting through `*.supabase.co`.
 */
export function isWebGoogleGisConfigured(): boolean {
  return Boolean(getGoogleWebClientId());
}

function loadGisScript(): Promise<GoogleAccountsIdApi> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity Services is only available in a browser.'));
  }

  const win = window as GisWindow;
  if (win.google?.accounts?.id) {
    return Promise.resolve(win.google.accounts.id);
  }

  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<GoogleAccountsIdApi>((resolve, reject) => {
    let settled = false;

    const finishError = (message: string) => {
      if (settled) return;
      settled = true;
      gisLoadPromise = null;
      reject(new Error(message));
    };

    const timeout = window.setTimeout(() => {
      finishError('Google Sign-In timed out while loading.');
    }, 10_000);

    const resolveIfReady = () => {
      if (settled) return;
      if (win.google?.accounts?.id) {
        settled = true;
        window.clearTimeout(timeout);
        resolve(win.google.accounts.id);
      } else {
        window.clearTimeout(timeout);
        finishError('Google Sign-In script loaded without initializing.');
      }
    };

    const existing = document.getElementById(GIS_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if (win.google?.accounts?.id) {
        resolveIfReady();
        return;
      }
      existing.addEventListener('load', resolveIfReady, { once: true });
      existing.addEventListener(
        'error',
        () => {
          window.clearTimeout(timeout);
          finishError('Unable to load Google Identity Services.');
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.id = GIS_SCRIPT_ID;
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = resolveIfReady;
    script.onerror = () => {
      window.clearTimeout(timeout);
      finishError('Unable to load Google Identity Services.');
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

async function createGisNoncePair(): Promise<{
  rawNonce?: string;
  hashedNonce?: string;
}> {
  if (
    typeof window === 'undefined' ||
    !window.crypto?.getRandomValues ||
    !window.crypto?.subtle?.digest ||
    typeof TextEncoder === 'undefined'
  ) {
    return {};
  }

  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const encoded = new TextEncoder().encode(rawNonce);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  const hashedNonce = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');

  return { rawNonce, hashedNonce };
}

/**
 * Web-only Google Identity Services (GIS) pill button that acquires an ID token
 * directly from `accounts.google.com` for `supabase.auth.signInWithIdToken` so
 * the user's Google prompt displays your own domain instead of `*.supabase.co`.
 */
export function GoogleWebSignInButton({
  mode,
  autoPrompt = false,
  onCredential,
  onError,
  onUnavailable,
}: GoogleWebSignInButtonProps) {
  const { isDark, colors } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  const onUnavailableRef = useRef(onUnavailable);

  useEffect(() => {
    onCredentialRef.current = onCredential;
    onErrorRef.current = onError;
    onUnavailableRef.current = onUnavailable;
  }, [onCredential, onError, onUnavailable]);

  const clientId = getGoogleWebClientId();

  useEffect(() => {
    if (!clientId) {
      onUnavailableRef.current?.();
      return;
    }

    let active = true;

    void Promise.all([loadGisScript(), createGisNoncePair()])
      .then(([gis, { rawNonce, hashedNonce }]) => {
        if (!active || !containerRef.current) {
          return;
        }

        const measuredWidth = Math.min(400, Math.max(220, containerRef.current.clientWidth || 320));
        containerRef.current.innerHTML = '';

        gis.initialize({
          client_id: clientId,
          ...(hashedNonce ? { nonce: hashedNonce } : {}),
          ux_mode: 'popup',
          context: mode === 'signup' ? 'signup' : 'signin',
          use_fedcm_for_prompt: true,
          itp_support: true,
          callback: (response) => {
            if (!active) return;
            const credential = response?.credential?.trim();
            if (!credential) {
              onErrorRef.current?.('Google Sign-In did not return an ID token. Please retry.');
              return;
            }
            onCredentialRef.current(credential, rawNonce);
          },
        });

        gis.renderButton(containerRef.current, {
          type: 'standard',
          theme: isDark ? 'filled_black' : 'outline',
          size: 'large',
          text: mode === 'signup' ? 'signup_with' : 'continue_with',
          shape: 'pill',
          logo_alignment: 'left',
          width: measuredWidth,
        });

        setReady(true);

        if (autoPrompt) {
          try {
            gis.prompt();
          } catch {
            // Ignore One Tap / FedCM suppression; rendered button remains interactive.
          }
        }
      })
      .catch(() => {
        if (!active) return;
        onUnavailableRef.current?.();
      });

    return () => {
      active = false;
      const win = typeof window !== 'undefined' ? (window as GisWindow) : null;
      try {
        win?.google?.accounts?.id?.cancel?.();
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, [clientId, isDark, mode, autoPrompt]);

  if (!clientId) {
    return null;
  }

  return (
    <View className="w-full items-center">
      {!ready ? (
        <View className="min-h-[44px] w-full flex-row items-center justify-center gap-2 rounded-full border border-border-strong bg-surface px-4">
          <ActivityIndicator size="small" color={colors.primary} />
          <Text className="text-xs font-medium text-ink-muted">Loading Google Sign-In...</Text>
        </View>
      ) : null}
      <div
        ref={containerRef}
        style={{
          width: '100%',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: ready ? 44 : 0,
        }}
      />
    </View>
  );
}
