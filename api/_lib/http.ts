import type { VercelRequest, VercelResponse } from '@vercel/node';

import type { ApiErrorResponse } from '../../types/database';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://www.docudash-ph.online',
  'https://docudash-ph.online',
  'https://docu-dash-ph.vercel.app',
];

function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS ?? '';
  const configured = raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]));
}

function normalizeHostHeader(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value.join(',') : (value ?? '');
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function isSameOriginRequest(req: VercelRequest, origin: string): boolean {
  const candidateHosts = [
    ...normalizeHostHeader(req.headers.host),
    ...normalizeHostHeader(req.headers['x-forwarded-host']).slice(0, 1),
  ];
  if (candidateHosts.length === 0) return false;
  try {
    const parsedHost = new URL(origin).host.toLowerCase();
    return candidateHosts.includes(parsedHost);
  } catch {
    return false;
  }
}

function isLoopbackHttpOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

function isAllowedLocalDevOrigin(origin: string, allowedOrigins: string[]): boolean {
  return isLoopbackHttpOrigin(origin) && allowedOrigins.some(isLoopbackHttpOrigin);
}

function applySecurityHeaders(res: VercelResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Vary', 'Origin');
}

/**
 * Applies strict CORS headers based on `ALLOWED_ORIGINS` (plus exact same-origin
 * requests) and handles `OPTIONS` preflight.
 *
 * Returns `true` if the response has already been sent (preflight or rejected
 * origin), meaning the caller should return immediately.
 */
export function applyCors(
  req: VercelRequest,
  res: VercelResponse,
  allowedMethods: string[] = ['POST', 'OPTIONS']
): boolean {
  applySecurityHeaders(res);

  const originHeader = req.headers.origin;
  const origin =
    typeof originHeader === 'string' ? originHeader.trim().replace(/\/+$/, '') : undefined;

  if (origin) {
    const allowedOrigins = getAllowedOrigins();
    const isAllowed =
      allowedOrigins.includes(origin) ||
      isSameOriginRequest(req, origin) ||
      isAllowedLocalDevOrigin(origin, allowedOrigins);

    if (!isAllowed) {
      sendError(res, 403, 'origin_not_allowed', 'Request origin is not permitted.');
      return true;
    }

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', allowedMethods.join(', '));
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }

  return false;
}

export function requireMethod(req: VercelRequest, method: 'POST' | 'GET'): void {
  if (req.method !== method) {
    throw new HttpError(405, 'method_not_allowed', `Only ${method} requests are accepted.`);
  }
}

export function parseJsonBody<T extends Record<string, unknown>>(req: VercelRequest): T {
  const { body } = req;

  if (body == null) {
    throw new HttpError(400, 'invalid_body', 'Request body is required.');
  }

  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new HttpError(400, 'invalid_body', 'Request body must be a JSON object.');
      }
      return parsed as T;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, 'invalid_json', 'Request body contains invalid JSON.');
    }
  }

  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', 'Request body must be a JSON object.');
  }

  return body as T;
}

export function sendJson<T>(res: VercelResponse, status: number, payload: T): void {
  applySecurityHeaders(res);
  res.status(status).json(payload);
}

export function sendError(
  res: VercelResponse,
  status: number,
  code: string,
  message: string
): void {
  const payload: ApiErrorResponse = { ok: false, code, error: message };
  sendJson(res, status, payload);
}

export function handleRouteError(res: VercelResponse, error: unknown): void {
  if (error instanceof HttpError) {
    sendError(res, error.status, error.code, error.message);
    return;
  }

  // Log server error details internally without leaking secrets or stack traces to clients.
  console.error('[DocuDash API error]', error);
  sendError(res, 500, 'internal_error', 'An unexpected server error occurred.');
}
