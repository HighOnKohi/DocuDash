import type {
  ApiErrorResponse,
  BotChallengeResponse,
  BotVerifyPayload,
  BotVerifyResponse,
} from '@/types/database';

import { getApiBaseUrl, ServiceError } from './supabase';

async function requestBotApi<T>(
  method: 'GET' | 'POST',
  body?: BotVerifyPayload
): Promise<T> {
  const url = `${getApiBaseUrl()}/api/bot-challenge`;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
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
      apiError?.error ?? `Human verification failed with status ${response.status}.`,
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

  return parsed as T;
}

/**
 * Requests a fresh server-signed human verification challenge from
 * `GET /api/bot-challenge`.
 */
export async function fetchBotChallenge(): Promise<BotChallengeResponse> {
  return requestBotApi<BotChallengeResponse>('GET');
}

/**
 * Verifies a solved challenge or Turnstile token against `POST /api/bot-challenge`
 * and returns a short-lived signed human-verification token.
 */
export async function verifyBotChallenge(
  payload: BotVerifyPayload
): Promise<BotVerifyResponse> {
  return requestBotApi<BotVerifyResponse>('POST', payload);
}
