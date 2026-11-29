import { createHmac } from 'node:crypto';

import type { BotVerifyPayload, BotVerifyResponse } from '../../types/database';
import { HttpError } from './http';

const VERIFIED_TOKEN_TTL_MS = 5 * 60 * 1000;
const SITEKEY_PATTERN = /^[0-9A-Za-z_-]{8,128}$/;
const NATIVE_REDIRECT_PATTERN = /^(docudash|exp|exps):\/\/[A-Za-z0-9._:/-]+$/;

interface SignedVerifiedClaims {
  k: 'verified';
  iat: number;
  exp: number;
}

export function getTurnstileSiteKeyIfConfigured(): string | null {
  const siteKey = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? '';
  return siteKey || null;
}

function getSigningSecret(): string {
  const secret =
    process.env.BOT_CHALLENGE_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.TURNSTILE_SECRET_KEY?.trim();

  if (!secret) {
    throw new HttpError(
      500,
      'server_misconfigured',
      'Bot verification signing secret is not configured on the server.'
    );
  }

  return secret;
}

function signEncodedPayload(encoded: string, secret: string): string {
  return createHmac('sha256', secret).update(encoded).digest('base64url');
}

/**
 * Renders a self-contained Cloudflare Turnstile verification page used by
 * native Android/iOS builds via `expo-web-browser` `openAuthSessionAsync`.
 */
export function renderNativeTurnstileHtml(input: {
  siteKey: string;
  redirectUrl: string;
  theme: 'light' | 'dark';
}): string {
  const siteKey = input.siteKey.trim();
  const redirectUrl = input.redirectUrl.trim();
  const theme = input.theme === 'dark' ? 'dark' : 'light';

  if (!SITEKEY_PATTERN.test(siteKey)) {
    throw new HttpError(
      500,
      'turnstile_misconfigured',
      'Cloudflare Turnstile site key format is invalid.'
    );
  }

  if (!NATIVE_REDIRECT_PATTERN.test(redirectUrl)) {
    throw new HttpError(
      400,
      'invalid_redirect',
      'Redirect URI must use the DocuDash native app scheme.'
    );
  }

  const isDark = theme === 'dark';
  const bg = isDark ? '#090E1A' : '#F8FAFC';
  const cardBg = isDark ? '#111827' : '#FFFFFF';
  const border = isDark ? '#1F2A44' : '#E2E8F0';
  const ink = isDark ? '#F8FAFC' : '#0F172A';
  const muted = isDark ? '#CBD5E1' : '#475569';
  const danger = isDark ? '#F87171' : '#B91C1C';
  const primary = isDark ? '#3B6AE6' : '#01227F';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>DocuDash Human Verification</title>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: ${bg};
      color: ${ink};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: ${cardBg};
      border: 1px solid ${border};
      border-radius: 16px;
      padding: 24px;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.08);
    }
    h1 { margin: 0 0 6px; font-size: 18px; font-weight: 700; }
    p { margin: 0 0 16px; font-size: 13px; line-height: 1.45; color: ${muted}; }
    #turnstile-box { min-height: 68px; display: flex; justify-content: center; }
    #status { margin-top: 12px; font-size: 12px; color: ${muted}; text-align: center; }
    #error { margin-top: 12px; font-size: 12px; color: ${danger}; text-align: center; display: none; }
    .btn {
      margin-top: 14px;
      width: 100%;
      padding: 12px 16px;
      border-radius: 999px;
      border: 1px solid ${border};
      background: transparent;
      color: ${primary};
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>DocuDash Security Check</h1>
    <p>Complete the Cloudflare Turnstile verification below to return to DocuDash.</p>
    <div id="turnstile-box"></div>
    <div id="status">Loading Cloudflare Turnstile...</div>
    <div id="error"></div>
    <button type="button" class="btn" onclick="cancelCheck()">Cancel</button>
  </div>
  <script>
    var SITE_KEY = ${JSON.stringify(siteKey)};
    var THEME = ${JSON.stringify(theme)};
    var REDIRECT_BASE = ${JSON.stringify(redirectUrl)};

    function finishWithParam(key, value) {
      var sep = REDIRECT_BASE.indexOf('?') >= 0 ? '&' : '?';
      window.location.replace(REDIRECT_BASE + sep + encodeURIComponent(key) + '=' + encodeURIComponent(value));
    }

    function cancelCheck() {
      finishWithParam('error', 'cancelled');
    }

    function mountTurnstile() {
      if (!window.turnstile) {
        setTimeout(mountTurnstile, 120);
        return;
      }
      document.getElementById('status').textContent = 'Protected by Cloudflare Turnstile';
      window.turnstile.render('#turnstile-box', {
        sitekey: SITE_KEY,
        theme: THEME,
        size: 'flexible',
        callback: function (token) {
          document.getElementById('status').textContent = 'Verified! Returning to DocuDash...';
          finishWithParam('token', token);
        },
        'error-callback': function (code) {
          var el = document.getElementById('error');
          el.style.display = 'block';
          el.textContent = code
            ? 'Cloudflare Turnstile error (' + code + '). Check widget hostnames.'
            : 'Cloudflare Turnstile failed. Please retry.';
        },
        'expired-callback': function () {
          var el = document.getElementById('error');
          el.style.display = 'block';
          el.textContent = 'Verification expired. Please confirm again.';
        }
      });
    }

    mountTurnstile();
  </script>
</body>
</html>`;
}

async function verifyTurnstileToken(turnstileToken: string, remoteIp?: string): Promise<void> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    throw new HttpError(
      500,
      'turnstile_not_configured',
      'Cloudflare Turnstile secret key is not configured on the server.'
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
      'Unable to verify Cloudflare Turnstile right now. Please try again.'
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
 * Verifies a Cloudflare Turnstile submission (plus honeypot check) and issues
 * a short-lived signed proof token for authentication requests.
 */
export async function verifyTurnstilePayload(
  payload: BotVerifyPayload,
  remoteIp?: string
): Promise<BotVerifyResponse> {
  if (typeof payload.honeypot === 'string' && payload.honeypot.trim().length > 0) {
    throw new HttpError(400, 'bot_detected', 'Automated submission detected. Please try again.');
  }

  const turnstileToken =
    typeof payload.turnstileToken === 'string' ? payload.turnstileToken.trim() : '';

  if (!turnstileToken) {
    throw new HttpError(
      400,
      'turnstile_required',
      'Please complete the Cloudflare Turnstile check before continuing.'
    );
  }

  await verifyTurnstileToken(turnstileToken, remoteIp);

  const secret = getSigningSecret();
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
