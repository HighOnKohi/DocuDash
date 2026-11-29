import type { VercelRequest, VercelResponse } from '@vercel/node';

import type { BotVerifyPayload } from '../types/database';
import { createBotChallenge, verifyBotChallengePayload } from './_lib/botChallenge';
import { applyCors, handleRouteError, HttpError, parseJsonBody, sendJson } from './_lib/http';

const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 40;
const ipHits = new Map<string, number[]>();

function getClientIp(req: VercelRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  } else if (Array.isArray(forwarded) && forwarded[0]?.trim()) {
    const first = forwarded[0].split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket?.remoteAddress?.trim() || 'unknown';
}

function enforceRateLimit(ip: string): void {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;

  if (ipHits.size > 500) {
    for (const [key, timestamps] of ipHits.entries()) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        ipHits.delete(key);
      } else {
        ipHits.set(key, recent);
      }
    }
  }

  const existing = (ipHits.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= RATE_MAX_REQUESTS) {
    throw new HttpError(
      429,
      'rate_limited',
      'Too many verification attempts. Please wait a few minutes before trying again.'
    );
  }

  existing.push(now);
  ipHits.set(ip, existing);
}

/**
 * GET / POST /api/bot-challenge
 *
 * Cross-platform human-verification endpoint protecting DocuDash sign-in and
 * registration across Web, Android, and iOS.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (applyCors(req, res, ['GET', 'POST', 'OPTIONS'])) {
    return;
  }

  try {
    const ip = getClientIp(req);
    enforceRateLimit(ip);

    if (req.method === 'GET') {
      const challenge = createBotChallenge();
      sendJson(res, 200, challenge);
      return;
    }

    if (req.method === 'POST') {
      const body = parseJsonBody<Record<string, unknown>>(req);
      const payload: BotVerifyPayload = {
        token: typeof body.token === 'string' ? body.token : undefined,
        answer: typeof body.answer === 'string' ? body.answer : undefined,
        honeypot: typeof body.honeypot === 'string' ? body.honeypot : undefined,
        turnstileToken:
          typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined,
      };
      const verified = await verifyBotChallengePayload(payload, ip === 'unknown' ? undefined : ip);
      sendJson(res, 200, verified);
      return;
    }

    throw new HttpError(405, 'method_not_allowed', 'Only GET and POST requests are accepted.');
  } catch (error) {
    handleRouteError(res, error);
  }
}
