import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

import { useTheme } from '@/contexts/ThemeContext';
import { getApiBaseUrl, PRODUCTION_APP_URL } from '@/services/supabase';

export interface TurnstileWidgetProps {
  siteKey: string;
  theme: 'light' | 'dark';
  disabled?: boolean;
  onToken: (token: string) => void;
  onExpired: () => void;
  onError: (message: string, errorCode?: string) => void;
}

const MIN_WIDGET_HEIGHT = 68;
const MAX_WIDGET_HEIGHT = 360;
const INITIAL_WIDGET_HEIGHT = 72;
const LOAD_TIMEOUT_MS = 15_000;

function resolveTurnstileBaseUrl(): { baseUrl: string; origin: string; hostname: string } {
  const raw = getApiBaseUrl() || PRODUCTION_APP_URL;
  const candidate = raw.endsWith('/') ? raw : `${raw}/`;
  try {
    const parsed = new URL(candidate);
    return {
      baseUrl: candidate,
      origin: parsed.origin,
      hostname: parsed.hostname,
    };
  } catch {
    return {
      baseUrl: `${PRODUCTION_APP_URL}/`,
      origin: PRODUCTION_APP_URL,
      hostname: 'docu-dash-ph.vercel.app',
    };
  }
}

function buildInlineTurnstileHtml(
  siteKey: string,
  theme: 'light' | 'dark',
  surfaceColor: string
): string {
  const safeSiteKey = JSON.stringify(siteKey.trim());
  const safeTheme = JSON.stringify(theme === 'dark' ? 'dark' : 'light');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: ${surfaceColor};
      overflow: hidden;
    }
    body {
      display: flex;
      justify-content: center;
      align-items: flex-start;
    }
    #turnstile-box {
      width: 100%;
      min-height: ${MIN_WIDGET_HEIGHT}px;
      display: flex;
      justify-content: center;
      align-items: center;
    }
  </style>
</head>
<body>
  <div id="turnstile-box"></div>
  <script>
    var SITE_KEY = ${safeSiteKey};
    var THEME = ${safeTheme};
    var widgetRendered = false;

    function post(payload) {
      try {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      } catch (e) {}
    }

    function measureHeight() {
      var el = document.getElementById('turnstile-box');
      if (!el) return ${INITIAL_WIDGET_HEIGHT};
      var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      var h = Math.max(
        el.scrollHeight || 0,
        rect ? Math.ceil(rect.height) : 0,
        document.documentElement ? document.documentElement.scrollHeight : 0
      );
      return h || ${INITIAL_WIDGET_HEIGHT};
    }

    function reportLoadError() {
      post({
        type: 'error',
        code: 'script_load_failed',
        message: 'Unable to load Cloudflare Turnstile. Check your internet connection and retry.'
      });
    }

    function setupResizeObserver() {
      var box = document.getElementById('turnstile-box');
      if (!box || typeof ResizeObserver === 'undefined') return;
      try {
        var ro = new ResizeObserver(function () {
          post({ type: 'resize', height: measureHeight() });
        });
        ro.observe(box);
      } catch (e) {}
    }

    window.onDocuDashTurnstileLoad = function () {
      if (widgetRendered || !window.turnstile) return;
      widgetRendered = true;
      setupResizeObserver();

      try {
        window.turnstile.render('#turnstile-box', {
          sitekey: SITE_KEY,
          theme: THEME,
          size: 'flexible',
          callback: function (token) {
            post({ type: 'token', token: token });
          },
          'expired-callback': function () {
            post({ type: 'expired' });
          },
          'error-callback': function (errorCode) {
            post({
              type: 'error',
              code: errorCode !== undefined && errorCode !== null ? String(errorCode) : undefined
            });
          }
        });
        setTimeout(function () {
          post({ type: 'ready', height: measureHeight() });
        }, 120);
      } catch (err) {
        post({
          type: 'error',
          code: 'render_failed',
          message: 'Unable to initialize Cloudflare Turnstile widget.'
        });
      }
    };
  </script>
  <script
    src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onDocuDashTurnstileLoad"
    async
    defer
    onerror="reportLoadError()"
  ></script>
</body>
</html>`;
}

/**
 * Native (Android / iOS) inline Cloudflare Turnstile widget rendered inside an
 * embedded WebView so residents never leave the app during human verification.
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
  const [ready, setReady] = useState(false);
  const [widgetHeight, setWidgetHeight] = useState(INITIAL_WIDGET_HEIGHT);

  const onTokenRef = useRef(onToken);
  const onExpiredRef = useRef(onExpired);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onTokenRef.current = onToken;
    onExpiredRef.current = onExpired;
    onErrorRef.current = onError;
  }, [onToken, onExpired, onError]);

  const trimmedSiteKey = siteKey.trim();
  const { baseUrl, origin: baseOrigin, hostname: baseHostname } = useMemo(
    () => resolveTurnstileBaseUrl(),
    []
  );
  const html = useMemo(
    () =>
      trimmedSiteKey ? buildInlineTurnstileHtml(trimmedSiteKey, theme, colors.surface) : '',
    [trimmedSiteKey, theme, colors.surface]
  );

  useEffect(() => {
    if (ready || !trimmedSiteKey) {
      return;
    }

    const timer = setTimeout(() => {
      onErrorRef.current(
        'Cloudflare Turnstile timed out while loading. Check your connection and tap Retry.',
        'timeout'
      );
    }, LOAD_TIMEOUT_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [ready, trimmedSiteKey]);

  function updateHeight(rawHeight: unknown) {
    if (typeof rawHeight !== 'number' || !Number.isFinite(rawHeight)) return;
    const clamped = Math.min(
      MAX_WIDGET_HEIGHT,
      Math.max(MIN_WIDGET_HEIGHT, Math.ceil(rawHeight) + 2)
    );
    setWidgetHeight(clamped);
  }

  function handleMessage(event: WebViewMessageEvent) {
    let payload: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(event.nativeEvent.data);
      if (parsed && typeof parsed === 'object') {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      return;
    }

    if (!payload) return;

    switch (payload.type) {
      case 'ready': {
        setReady(true);
        updateHeight(payload.height);
        break;
      }
      case 'resize': {
        updateHeight(payload.height);
        break;
      }
      case 'token': {
        if (typeof payload.token === 'string' && payload.token.trim()) {
          setReady(true);
          onTokenRef.current(payload.token.trim());
        }
        break;
      }
      case 'expired': {
        onExpiredRef.current();
        break;
      }
      case 'error': {
        setReady(true);
        const code = typeof payload.code === 'string' ? payload.code : undefined;
        const customMessage =
          typeof payload.message === 'string' && payload.message.trim()
            ? payload.message.trim()
            : undefined;

        if (code === '110200') {
          onErrorRef.current(
            `Cloudflare Turnstile is not authorized for "${baseHostname}" (error 110200). Add this hostname in Cloudflare Turnstile settings.`,
            code
          );
          return;
        }

        onErrorRef.current(
          customMessage ??
            (code
              ? `Cloudflare Turnstile error (${code}). Please retry.`
              : 'Cloudflare Turnstile could not complete verification. Please retry.'),
          code
        );
        break;
      }
      default:
        break;
    }
  }

  function handleShouldStartLoad(request: ShouldStartLoadRequest): boolean {
    const url = request.url ?? '';
    if (
      !url ||
      url.startsWith('about:blank') ||
      url.startsWith('about:srcdoc') ||
      url.startsWith('data:')
    ) {
      return true;
    }

    try {
      const parsed = new URL(url);
      if (
        parsed.origin === baseOrigin ||
        parsed.hostname === 'challenges.cloudflare.com' ||
        parsed.hostname.endsWith('.cloudflare.com')
      ) {
        return true;
      }

      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void Linking.openURL(url).catch(() => {});
      }
    } catch {
      return false;
    }

    return false;
  }

  if (!trimmedSiteKey) {
    return (
      <View className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 dark:border-red-800 dark:bg-red-950/50">
        <Text className="text-xs font-medium text-red-700 dark:text-red-300">
          Cloudflare Turnstile is not configured (missing EXPO_PUBLIC_TURNSTILE_SITE_KEY).
        </Text>
      </View>
    );
  }

  return (
    <View
      pointerEvents={disabled ? 'none' : 'auto'}
      style={{ height: widgetHeight }}
      className="relative w-full overflow-hidden rounded-xl bg-surface"
    >
      <WebView
        source={{ html, baseUrl }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        scrollEnabled={false}
        nestedScrollEnabled={false}
        overScrollMode="never"
        bounces={false}
        mixedContentMode="compatibility"
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={handleShouldStartLoad}
        onMessage={handleMessage}
        onError={() => {
          setReady(true);
          onErrorRef.current(
            'Unable to display Cloudflare Turnstile. Check your internet connection and retry.'
          );
        }}
        onHttpError={() => {
          setReady(true);
          onErrorRef.current('Cloudflare Turnstile returned an HTTP error. Please retry.');
        }}
        style={{
          flex: 1,
          backgroundColor: 'transparent',
          opacity: disabled ? 0.6 : 1,
        }}
      />

      {!ready ? (
        <View className="absolute inset-0 flex-row items-center gap-2.5 rounded-xl border border-border-strong bg-surface px-3.5 py-3">
          <ActivityIndicator size="small" color={colors.primary} />
          <Text className="text-xs font-medium text-ink-muted">
            Loading Cloudflare Turnstile...
          </Text>
        </View>
      ) : null}
    </View>
  );
}
