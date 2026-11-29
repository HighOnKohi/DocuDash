import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { useTheme } from '@/contexts/ThemeContext';

import type { TurnstileWidgetProps } from './TurnstileWidget';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: (errorCode?: string) => void;
    }
  ) => string;
  remove: (widgetId: string) => void;
}

type TurnstileWindow = Window & {
  turnstile?: TurnstileApi;
};

const TURNSTILE_SCRIPT_ID = 'docudash-cf-turnstile-script';
const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptLoadPromise: Promise<TurnstileApi> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Cloudflare Turnstile is only available in the browser.'));
  }

  const win = window as TurnstileWindow;
  if (win.turnstile) {
    return Promise.resolve(win.turnstile);
  }

  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<TurnstileApi>((resolve, reject) => {
    let settled = false;

    const finishError = (message: string) => {
      if (settled) return;
      settled = true;
      scriptLoadPromise = null;
      reject(new Error(message));
    };

    const timeout = window.setTimeout(() => {
      finishError('Cloudflare Turnstile timed out while loading.');
    }, 10_000);

    const resolveIfReady = () => {
      if (settled) return;
      if (win.turnstile) {
        settled = true;
        window.clearTimeout(timeout);
        resolve(win.turnstile);
      } else {
        window.clearTimeout(timeout);
        finishError('Cloudflare Turnstile script loaded without initializing.');
      }
    };

    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', resolveIfReady, { once: true });
      existing.addEventListener(
        'error',
        () => {
          window.clearTimeout(timeout);
          finishError('Unable to load Cloudflare Turnstile.');
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = resolveIfReady;
    script.onerror = () => {
      window.clearTimeout(timeout);
      finishError('Unable to load Cloudflare Turnstile.');
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

/**
 * Web-only live Cloudflare Turnstile widget rendered explicitly inside a clean
 * container and validated server-side via `/api/bot-challenge`.
 */
export function TurnstileWidget({
  siteKey,
  theme,
  disabled = false,
  onToken,
  onExpired,
  onError,
}: TurnstileWidgetProps) {
  const { colors } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const onTokenRef = useRef(onToken);
  const onExpiredRef = useRef(onExpired);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onTokenRef.current = onToken;
    onExpiredRef.current = onExpired;
    onErrorRef.current = onError;
  }, [onToken, onExpired, onError]);

  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    let widgetId: string | null = null;

    void loadTurnstileScript()
      .then((turnstile) => {
        if (!active || !containerRef.current) {
          return;
        }
        containerRef.current.innerHTML = '';
        widgetId = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme,
          size: 'flexible',
          callback: (token: string) => {
            if (active) {
              onTokenRef.current(token);
            }
          },
          'expired-callback': () => {
            if (active) {
              onExpiredRef.current();
            }
          },
          'error-callback': (errorCode?: string | number) => {
            if (!active) return;
            const normalizedCode =
              errorCode !== undefined && errorCode !== null ? String(errorCode) : undefined;
            const hostname =
              typeof window !== 'undefined' && window.location?.hostname
                ? window.location.hostname
                : 'this host';

            if (normalizedCode === '110200') {
              onErrorRef.current(
                `Cloudflare Turnstile is not authorized for "${hostname}" (error 110200). Switched to the built-in security check.`,
                normalizedCode
              );
              return;
            }

            onErrorRef.current(
              normalizedCode
                ? `Cloudflare Turnstile error (${normalizedCode}). You can retry or switch to the built-in check.`
                : 'Cloudflare Turnstile could not complete verification.',
              normalizedCode
            );
          },
        });
        setReady(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error ? error.message : 'Unable to load Cloudflare Turnstile.';
        onErrorRef.current(message);
      });

    return () => {
      active = false;
      const win = typeof window !== 'undefined' ? (window as TurnstileWindow) : null;
      if (widgetId && win?.turnstile) {
        try {
          win.turnstile.remove(widgetId);
        } catch {
          // Ignore teardown errors if DOM node already unmounted.
        }
      }
    };
  }, [siteKey, theme]);

  return (
    <View className="w-full gap-2">
      {!ready ? (
        <View className="flex-row items-center gap-2.5 rounded-xl border border-border-strong bg-surface px-3.5 py-3">
          <ActivityIndicator size="small" color={colors.primary} />
          <Text className="text-xs font-medium text-ink-muted">
            Loading Cloudflare Turnstile...
          </Text>
        </View>
      ) : null}
      <div
        ref={containerRef}
        style={{
          width: '100%',
          minHeight: ready ? 65 : 0,
          pointerEvents: disabled ? 'none' : 'auto',
          opacity: disabled ? 0.6 : 1,
        }}
      />
    </View>
  );
}
