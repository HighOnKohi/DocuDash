import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import type {
  BotChallengeResponse,
  BotVerifyPayload,
  BotVerifyResponse,
} from '../../types/database';
import { HttpError } from './http';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const VERIFIED_TOKEN_TTL_MS = 5 * 60 * 1000;
const MIN_HUMAN_DURATION_MS = 1200;

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
] as const;

interface SignedChallengeClaims {
  k: 'challenge';
  cid: string;
  iat: number;
  exp: number;
  min: number;
  h: string;
}

interface SignedVerifiedClaims {
  k: 'verified';
  iat: number;
  exp: number;
}

function getBotChallengeSecret(): string {
  const secret =
    process.env.BOT_CHALLENGE_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!secret) {
    throw new HttpError(
      500,
      'server_misconfigured',
      'Bot protection signing secret is not configured on the server.'
    );
  }

  return secret;
}

function signEncodedPayload(encoded: string, secret: string): string {
  return createHmac('sha256', secret).update(encoded).digest('base64url');
}

function verifySignedToken<T extends SignedChallengeClaims | SignedVerifiedClaims>(
  token: string,
  secret: string
): T {
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new HttpError(400, 'invalid_challenge', 'Verification token is malformed.');
  }

  const encoded = parts[0] ?? '';
  const providedSig = parts[1] ?? '';
  if (!encoded || !providedSig) {
    throw new HttpError(400, 'invalid_challenge', 'Verification token is incomplete.');
  }

  const expectedSig = signEncodedPayload(encoded, secret);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    throw new HttpError(400, 'invalid_challenge', 'Verification signature is invalid.');
  }

  try {
    const raw = Buffer.from(encoded, 'base64url').toString('utf8');
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError(400, 'invalid_challenge', 'Verification payload could not be decoded.');
  }
}

function hashChallengeAnswer(secret: string, challengeId: string, answer: string): string {
  return createHash('sha256')
    .update(`${secret}:ans:${challengeId}:${answer.trim().toLowerCase()}`)
    .digest('base64url');
}

function formatNumberToken(value: number, useWord: boolean): string {
  if (useWord && value >= 0 && value < NUMBER_WORDS.length) {
    return NUMBER_WORDS[value] ?? String(value);
  }
  return String(value);
}

function pickDistinctNumbers(count: number, min: number, max: number): number[] {
  const chosen = new Set<number>();
  while (chosen.size < count) {
    chosen.add(randomInt(min, max + 1));
  }
  return Array.from(chosen);
}

function buildRandomChallenge(): { prompt: string; hint: string; answer: string } {
  const variant = randomInt(0, 4);

  switch (variant) {
    case 0: {
      const a = randomInt(2, 13);
      const b = randomInt(2, 13);
      const wordFirst = randomInt(0, 2) === 0;
      const left = formatNumberToken(a, wordFirst);
      const right = formatNumberToken(b, !wordFirst);
      return {
        prompt: `What is ${left} + ${right}?`,
        hint: 'Enter the sum using digits (for example: 14).',
        answer: String(a + b),
      };
    }
    case 1: {
      const larger = randomInt(10, 20);
      const smaller = randomInt(2, 10);
      const wordRight = randomInt(0, 2) === 0;
      const right = formatNumberToken(smaller, wordRight);
      const op = wordRight ? '-' : 'minus';
      return {
        prompt: `What is ${larger} ${op} ${right}?`,
        hint: 'Enter the difference using digits (for example: 9).',
        answer: String(larger - smaller),
      };
    }
    case 2: {
      const nums = pickDistinctNumbers(3, 5, 49);
      const askLargest = randomInt(0, 2) === 0;
      const answer = askLargest ? Math.max(...nums) : Math.min(...nums);
      return {
        prompt: `Enter the ${askLargest ? 'largest' : 'smallest'} number: ${nums.join(', ')}`,
        hint: 'Type only the matching number.',
        answer: String(answer),
      };
    }
    default: {
      if (randomInt(0, 2) === 0) {
        const nums = pickDistinctNumbers(3, 10, 89);
        const index = randomInt(0, 3);
        const ordinal = index === 0 ? '1st' : index === 1 ? '2nd' : '3rd';
        return {
          prompt: `Enter the ${ordinal} number: ${nums.join(', ')}`,
          hint: 'Type only the selected number.',
          answer: String(nums[index] ?? nums[0] ?? 10),
        };
      }
      const digitsCount = randomInt(4, 7);
      const minVal = 10 ** (digitsCount - 1);
      const maxVal = 10 ** digitsCount - 1;
      const sample = randomInt(minVal, maxVal + 1);
      return {
        prompt: `How many digits are in ${sample}?`,
        hint: 'Enter the total count of digits.',
        answer: String(digitsCount),
      };
    }
  }
}

export function getTurnstileSiteKeyIfConfigured(): string | null {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  if (secret && siteKey) {
    return siteKey;
  }
  return null;
}

/**
 * Generates a stateless HMAC-SHA256 signed human-verification challenge.
 * Plaintext answers never appear inside the signed token.
 */
export function createBotChallenge(): BotChallengeResponse {
  const secret = getBotChallengeSecret();
  const challengeId = randomBytes(12).toString('hex');
  const iat = Date.now();
  const exp = iat + CHALLENGE_TTL_MS;
  const { prompt, hint, answer } = buildRandomChallenge();

  const claims: SignedChallengeClaims = {
    k: 'challenge',
    cid: challengeId,
    iat,
    exp,
    min: MIN_HUMAN_DURATION_MS,
    h: hashChallengeAnswer(secret, challengeId, answer),
  };

  const encoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const token = `${encoded}.${signEncodedPayload(encoded, secret)}`;

  return {
    ok: true,
    challengeId,
    prompt,
    hint,
    inputMode: 'numeric',
    token,
    minDurationMs: MIN_HUMAN_DURATION_MS,
    expiresAt: new Date(exp).toISOString(),
    turnstileSiteKey: getTurnstileSiteKeyIfConfigured(),
  };
}

async function verifyTurnstileToken(turnstileToken: string, remoteIp?: string): Promise<void> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    throw new HttpError(
      400,
      'turnstile_not_configured',
      'Turnstile verification is not enabled on this server.'
    );
  }

  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', turnstileToken);
  if (remoteIp) {
    form.set('remoteip', remoteIp);
  }

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });

  if (!response.ok) {
    throw new HttpError(
      502,
      'turnstile_unavailable',
      'Unable to verify bot protection challenge right now. Please try again.'
    );
  }

  const result = (await response.json()) as {
    success?: boolean;
    'error-codes'?: string[];
  };
  if (!result.success) {
    const errorCodes = Array.isArray(result['error-codes']) ? result['error-codes'] : [];
    console.warn('[DocuDash Turnstile verify failed]', errorCodes);

    if (errorCodes.includes('invalid-input-secret')) {
      throw new HttpError(
        500,
        'turnstile_misconfigured',
        'Turnstile secret key configuration is invalid on the server.'
      );
    }
    if (errorCodes.includes('timeout-or-duplicate')) {
      throw new HttpError(
        400,
        'turnstile_expired',
        'Verification token expired or was already used. Please verify again.'
      );
    }

    throw new HttpError(
      400,
      'turnstile_failed',
      'Human verification could not be confirmed. Please retry.'
    );
  }
}

/**
 * Verifies a client challenge submission (honeypot check, optional Cloudflare
 * Turnstile verification, or HMAC challenge + dwell-time + salted answer hash).
 */
export async function verifyBotChallengePayload(
  payload: BotVerifyPayload,
  remoteIp?: string
): Promise<BotVerifyResponse> {
  if (typeof payload.honeypot === 'string' && payload.honeypot.trim().length > 0) {
    throw new HttpError(400, 'bot_detected', 'Automated submission detected. Please try again.');
  }

  const secret = getBotChallengeSecret();
  const turnstileToken = typeof payload.turnstileToken === 'string' ? payload.turnstileToken.trim() : '';

  if (turnstileToken) {
    await verifyTurnstileToken(turnstileToken, remoteIp);
  } else {
    const token = typeof payload.token === 'string' ? payload.token.trim() : '';
    const answer = typeof payload.answer === 'string' ? payload.answer.trim().toLowerCase() : '';

    if (!token || !answer) {
      throw new HttpError(
        400,
        'answer_required',
        'Please complete the verification prompt before continuing.'
      );
    }

    const claims = verifySignedToken<SignedChallengeClaims>(token, secret);
    if (claims.k !== 'challenge' || !claims.cid || !claims.h) {
      throw new HttpError(400, 'invalid_challenge', 'Invalid verification challenge token.');
    }

    const now = Date.now();
    if (now > claims.exp) {
      throw new HttpError(
        400,
        'challenge_expired',
        'This verification prompt has expired. Please solve the refreshed prompt.'
      );
    }

    if (now - claims.iat < claims.min) {
      throw new HttpError(
        400,
        'too_fast',
        'Verification was submitted too quickly. Please wait a moment and try again.'
      );
    }

    const expectedHash = hashChallengeAnswer(secret, claims.cid, answer);
    const providedBuf = Buffer.from(expectedHash, 'utf8');
    const storedBuf = Buffer.from(claims.h, 'utf8');

    if (providedBuf.length !== storedBuf.length || !timingSafeEqual(providedBuf, storedBuf)) {
      throw new HttpError(
        400,
        'invalid_answer',
        'Incorrect answer. Please solve the new verification prompt.'
      );
    }
  }

  const now = Date.now();
  const exp = now + VERIFIED_TOKEN_TTL_MS;
  const verifiedClaims: SignedVerifiedClaims = {
    k: 'verified',
    iat: now,
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(verifiedClaims), 'utf8').toString('base64url');
  const verifiedToken = `${encoded}.${signEncodedPayload(encoded, secret)}`;

  return {
    ok: true,
    verifiedToken,
    expiresAt: new Date(exp).toISOString(),
  };
}
