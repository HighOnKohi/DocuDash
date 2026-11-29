import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import type {
  ApiErrorResponse,
  BotVerifyPayload,
  BotVerifyResponse,
} from '@/types/database';

import { getApiBaseUrl, ServiceError } from './supabase';

export function getTurnstileSiteKey(): string {
  return process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? '';
}

/**
 * Verifies a Cloudflare Turnstile token against `POST /api/bot-challenge`
 * and returns a short-lived signed proof token.
 */
export async function verifyBotChallenge(
  payload: BotVerifyPayload
): Promise<BotVerifyResponse> {
  const url = `${getApiBaseUrl()}/api/bot-challenge`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (networkError) {
    throw new ServiceError(
      'Unable to reach the DocuDash verification service. Check your connection and try again.',
      {
        code: 'network_error',
        cause: networkError,
      }
    );
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    // Non-JSON response handled below.
  }

  if (!response.ok) {
    const apiError = parsed as Partial<ApiErrorResponse> | null;
    throw new ServiceError(
      apiError?.error ?? `Cloudflare Turnstile verification failed (${response.status}).`,
      {
        code: apiError?.code ?? 'bot_verification_failed',
        status: response.status,
      }
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new ServiceError('Invalid response from verification service.', {
      code: 'invalid_bot_response',
      status: response.status,
    });
  }

  return parsed as BotVerifyResponse;
}

/**
 * Opens the hosted Cloudflare Turnstile page in a native auth browser sheet
 * (Android Chrome Custom Tabs / iOS Safari View Controller) and returns the
 * Turnstile token, or `null` if cancelled by the user.
 */
export async function openNativeTurnstileSession(
  theme: 'light' | 'dark'
): Promise<string | null> {
  const redirectUrl = Linking.createURL('turnstile-callback');
  const challengeUrl =
    `${getApiBaseUrl()}/api/bot-challenge` +
    `?format=html&redirect=${encodeURIComponent(redirectUrl)}` +
    `&theme=${theme === 'dark' ? 'dark' : 'light'}`;

  const result = await WebBrowser.openAuthSessionAsync(challengeUrl, redirectUrl);
  if (result.type === 'cancel' || result.type === 'dismiss') {
    return null;
  }
  if (result.type !== 'success' || !result.url) {
    throw new ServiceError('Cloudflare Turnstile check did not complete. Please try again.', {
      code: 'turnstile_incomplete',
    });
  }

  const queryIndex = result.url.indexOf('?');
  const searchRaw = queryIndex >= 0 ? result.url.slice(queryIndex + 1) : '';
  const params = new URLSearchParams(searchRaw);
  const error = params.get('error')?.trim();
  const token = params.get('token')?.trim();

  if (error === 'cancelled') {
    return null;
  }
  if (error) {
    throw new ServiceError(`Cloudflare Turnstile failed (${error}). Please try again.`, {
      code: 'turnstile_failed',
    });
  }
  if (!token) {
    throw new ServiceError('Missing Cloudflare Turnstile token. Please try again.', {
      code: 'turnstile_missing_token',
    });
  }

  return token;
}
