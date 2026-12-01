import type { AuthChangeEvent, EmailOtpType, Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import type {
  DeleteAccountResponse,
  OAuthProvider,
  Profile,
  ProfileUpdate,
  UserRole,
} from '@/types/database';
import { validatePhilippinePhoneNumber } from '@/constants/phone';

import {
  signOutNativeGoogle,
  tryNativeGoogleSignIn,
} from './nativeGoogleAuth';
import {
  callApi,
  getAppOrigin,
  getSupabaseClient,
  requireAuthenticatedUserId,
  ServiceError,
  toServiceError,
} from './supabase';

try {
  WebBrowser.maybeCompleteAuthSession();
} catch {
  // Ignore when invoked outside browser/native runtime contexts.
}

export interface RegisterInput {
  email: string;
  password: string;
  fullName: string;
  address: string;
  contactNumber: string;
  /** Structured PSGC barangay fields for automatic barangay assignment. */
  barangayCode?: string | null;
  barangayName?: string;
  cityMunicipality?: string;
  province?: string;
  region?: string;
  /** Explicit Data Privacy Act (RA 10173) consent checkbox value. Must be `true`. */
  privacyConsentAccepted: boolean;
  /** Explicit Terms & Conditions acceptance checkbox value. Must be `true`. */
  termsAccepted: boolean;
}

export interface RegisterResult {
  user: User | null;
  session: Session | null;
  needsEmailConfirmation: boolean;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginResult {
  user: User;
  session: Session;
  profile: Profile | null;
}

export interface CompleteOAuthProfileInput {
  fullName: string;
  address: string;
  contactNumber: string;
  barangayCode?: string | null;
  barangayName?: string;
  cityMunicipality?: string;
  province?: string;
  region?: string;
  privacyConsentAccepted: boolean;
  termsAccepted: boolean;
}

export type OAuthSignInResult =
  | { status: 'redirecting' }
  | { status: 'cancelled' }
  | {
      status: 'authenticated';
      session: Session;
      user: User;
      profile: Profile | null;
    };

export interface OAuthCallbackParams {
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  tokenHash: string | null;
  type: string | null;
  error: string | null;
  errorDescription: string | null;
}

export interface AuthCallbackCompletionResult {
  session: Session | null;
  confirmedEmail: boolean;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// SHA-256 digest of the normalized App Manager email so no address literal is bundled into client code.
const APP_MANAGER_EMAIL_SHA256 =
  '88b2c744fe13355b5bb5136dad2cc5773f0c41a9f0eb20cbbb965d633ee2996a';

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Hex(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }

  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length + 8) % 64 !== 0) {
    bytes.push(0);
  }
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((highBits >>> shift) & 0xff);
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((lowBits >>> shift) & 0xff);

  const hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const w = new Array<number>(64).fill(0);

  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const idx = offset + i * 4;
      w[i] =
        ((bytes[idx]! << 24) |
          (bytes[idx + 1]! << 16) |
          (bytes[idx + 2]! << 8) |
          bytes[idx + 3]!) >>>
        0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = hash as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0]! + a) >>> 0;
    hash[1] = (hash[1]! + b) >>> 0;
    hash[2] = (hash[2]! + c) >>> 0;
    hash[3] = (hash[3]! + d) >>> 0;
    hash[4] = (hash[4]! + e) >>> 0;
    hash[5] = (hash[5]! + f) >>> 0;
    hash[6] = (hash[6]! + g) >>> 0;
    hash[7] = (hash[7]! + h) >>> 0;
  }

  return hash.map((word) => word.toString(16).padStart(8, '0')).join('');
}

export function isAppManagerEmail(email?: string | null): boolean {
  if (!email) return false;
  return sha256Hex(email.trim().toLowerCase()) === APP_MANAGER_EMAIL_SHA256;
}

export function isStaffRole(role?: UserRole | null): boolean {
  return role === 'staff' || role === 'admin';
}

export function isAdminRole(role?: UserRole | null): boolean {
  return role === 'admin';
}

function validateResidentDetailsInput(input: CompleteOAuthProfileInput): {
  fullName: string;
  address: string;
  contactNumber: string;
  barangayCode: string | null;
  barangayName: string | null;
  cityMunicipality: string | null;
  province: string | null;
  region: string | null;
} {
  if (!input.privacyConsentAccepted) {
    throw new ServiceError(
      'You must accept the Data Privacy Act (RA 10173) notice before creating an account.',
      { code: 'privacy_consent_required' }
    );
  }
  if (!input.termsAccepted) {
    throw new ServiceError(
      'You must agree to the Terms & Conditions before creating an account.',
      { code: 'terms_required' }
    );
  }

  const fullName = input.fullName.trim();
  const address = input.address.trim();
  const contactNumber = input.contactNumber.trim();

  if (fullName.length < 2 || fullName.length > 120) {
    throw new ServiceError('Full name must be between 2 and 120 characters.', {
      code: 'invalid_full_name',
    });
  }
  if (address.length < 5 || address.length > 300) {
    throw new ServiceError('Address must be between 5 and 300 characters.', {
      code: 'invalid_address',
    });
  }
  const phoneCheck = validatePhilippinePhoneNumber(contactNumber);
  if (!phoneCheck.ok) {
    throw new ServiceError(phoneCheck.error, { code: 'invalid_contact_number' });
  }

  return {
    fullName,
    address,
    contactNumber: phoneCheck.normalized,
    barangayCode: input.barangayCode?.trim() || null,
    barangayName: input.barangayName?.trim() || null,
    cityMunicipality: input.cityMunicipality?.trim() || null,
    province: input.province?.trim() || null,
    region: input.region?.trim() || null,
  };
}

/**
 * Registers a new resident account. Enforces explicit RA 10173 consent both
 * client-side and via the `on_auth_user_created` Postgres trigger (which also
 * forces `role = 'resident'`), and blocks duplicate email registrations.
 */
export async function register(input: RegisterInput): Promise<RegisterResult> {
  const email = input.email.trim().toLowerCase();
  if (!email || !EMAIL_PATTERN.test(email)) {
    throw new ServiceError('Please enter a valid email address.', { code: 'invalid_email' });
  }
  if (input.password.length < 8) {
    throw new ServiceError('Password must be at least 8 characters long.', {
      code: 'weak_password',
    });
  }

  const validated = validateResidentDetailsInput(input);
  const nowIso = new Date().toISOString();
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: input.password,
    options: {
      emailRedirectTo: `${getAppOrigin()}/auth-callback`,
      data: {
        full_name: validated.fullName,
        address: validated.address,
        contact_number: validated.contactNumber,
        barangay_code: validated.barangayCode,
        barangay_name: validated.barangayName,
        city_municipality: validated.cityMunicipality,
        province: validated.province,
        region: validated.region,
        privacy_consent_at: nowIso,
        terms_accepted_at: nowIso,
      },
    },
  });

  if (error) {
    if (/already\s*(registered|exists|in\s*use)/i.test(error.message)) {
      throw new ServiceError(
        'An account with this email address is already registered. Please sign in instead, or continue with Google.',
        { code: 'email_already_registered', status: 409, cause: error }
      );
    }
    throw toServiceError(error, 'Unable to create your account.');
  }

  // When Supabase email confirmation is enabled, signing up with an existing
  // email returns a obfuscated user object with an empty `identities` array.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new ServiceError(
      'An account with this email address is already registered. Please sign in instead, or continue with Google.',
      { code: 'email_already_registered', status: 409 }
    );
  }

  return {
    user: data.user,
    session: data.session,
    needsEmailConfirmation: Boolean(data.user && !data.session),
  };
}

/** Signs in with email/password and loads the corresponding `profiles` row. */
export async function login(input: LoginInput): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase();
  if (!email || !input.password) {
    throw new ServiceError('Email and password are required.', { code: 'invalid_credentials' });
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: input.password,
  });

  if (error) {
    throw toServiceError(error, 'Invalid email or password.');
  }

  if (!data.session || !data.user) {
    throw new ServiceError('Sign-in succeeded but no active session was returned.', {
      code: 'missing_session',
    });
  }

  const profile = await getCurrentProfile(data.user.id);
  if (!profile && !isAppManagerEmail(data.user.email)) {
    throw new ServiceError(
      'Account profile was not found. Please contact the barangay office for assistance.',
      { code: 'profile_not_found' }
    );
  }

  return {
    user: data.user,
    session: data.session,
    profile,
  };
}

/** Signs out the current user and clears persisted session tokens. */
export async function logout(): Promise<void> {
  await signOutNativeGoogle().catch(() => {});
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw toServiceError(error, 'Unable to sign out.');
  }
}

/**
 * Permanently erases the current resident account, uploaded requirement files,
 * requests, and reserved pickup slots via Vercel `POST /api/delete-account`.
 */
export async function deleteAccount(confirmation: string): Promise<DeleteAccountResponse> {
  if (confirmation.trim() !== 'DELETE') {
    throw new ServiceError('Type DELETE in uppercase to confirm permanent account deletion.', {
      code: 'confirmation_required',
    });
  }

  const result = await callApi<DeleteAccountResponse>('/api/delete-account', {
    method: 'POST',
    body: { confirmation: 'DELETE' },
  });

  await getSupabaseClient()
    .auth.signOut({ scope: 'local' })
    .catch(() => {});

  return result;
}

/** Sends a password reset link to the specified email address. */
export async function sendPasswordReset(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new ServiceError('Please enter your email address.', { code: 'invalid_email' });
  }

  const supabase = getSupabaseClient();
  const redirectTo = `${getAppOrigin()}/reset-password`;

  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, { redirectTo });
  if (error) {
    throw toServiceError(error, 'Unable to send password reset email.');
  }
}

export interface RecoveryUrlParams {
  tokenHash: string | null;
  code: string | null;
  type: string | null;
  errorDescription: string | null;
}

/**
 * Returns `true` when running on web at the `/reset-password` route or with
 * `type=recovery` in query/hash params so AuthContext can keep the user on the
 * password reset screen instead of redirecting to a dashboard.
 */
export function isRecoveryUrl(): boolean {
  if (typeof window === 'undefined' || !window.location) {
    return false;
  }

  const { pathname, search, hash } = window.location;
  if (pathname === '/reset-password') {
    return true;
  }

  return /(?:^|[?&#])type=recovery(?:&|$)/i.test(`${search}&${hash}`);
}

/** Reads recovery parameters from both query string and URL fragment on web. */
export function parseRecoveryUrlParams(): RecoveryUrlParams {
  if (typeof window === 'undefined' || !window.location) {
    return { tokenHash: null, code: null, type: null, errorDescription: null };
  }

  const searchParams = new URLSearchParams(window.location.search ?? '');
  const hashRaw = (window.location.hash ?? '').replace(/^#/, '');
  const hashParams = new URLSearchParams(hashRaw);

  return {
    tokenHash: searchParams.get('token_hash') ?? hashParams.get('token_hash'),
    code: searchParams.get('code') ?? hashParams.get('code'),
    type: searchParams.get('type') ?? hashParams.get('type'),
    errorDescription: searchParams.get('error_description') ?? hashParams.get('error_description'),
  };
}

/**
 * Verifies a Supabase password recovery link via `token_hash` (cross-device
 * safe), PKCE `code`, or an already-parsed fragment recovery session.
 */
export async function establishPasswordRecoverySession(params?: {
  tokenHash?: string | null;
  code?: string | null;
  errorDescription?: string | null;
}): Promise<Session> {
  if (params?.errorDescription?.trim()) {
    throw new ServiceError(params.errorDescription.trim(), {
      code: 'recovery_link_error',
    });
  }

  const supabase = getSupabaseClient();
  const tokenHash = params?.tokenHash?.trim() ?? '';
  const code = params?.code?.trim() ?? '';

  if (tokenHash) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'recovery',
    });
    if (error) {
      throw toServiceError(
        error,
        'This password reset link is invalid or has expired. Please request a new reset email.'
      );
    }
    if (data.session) {
      return data.session;
    }
  }

  if (code) {
    const existing = await getSession();
    if (existing) {
      return existing;
    }

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      throw toServiceError(
        error,
        'This password reset link is invalid or has expired. Please request a new reset email.'
      );
    }
    if (data.session) {
      return data.session;
    }
  }

  const existing = await getSession();
  if (existing) {
    return existing;
  }

  throw new ServiceError(
    'This password reset link is invalid or has expired. Please request a new reset email.',
    { code: 'invalid_recovery_link' }
  );
}

/**
 * Returns `true` when the user already has an email/password credential (either
 * signed up with email/password, provisioned with a temporary password, or set
 * a password later via `updateUser`).
 */
export function hasAccountPassword(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.user_metadata?.has_password === true) return true;
  if (user.user_metadata?.must_change_password === true) return true;

  const appMeta = (user.app_metadata ?? {}) as {
    provider?: unknown;
    providers?: unknown;
  };
  if (appMeta.provider === 'email') return true;
  if (Array.isArray(appMeta.providers) && appMeta.providers.includes('email')) {
    return true;
  }

  return false;
}

/**
 * Attaches an initial password to a signed-in OAuth account (such as Google)
 * so the user can also sign in with email & password in the future.
 */
export async function setInitialAccountPassword(newPassword: string): Promise<void> {
  if (newPassword.length < 8) {
    throw new ServiceError('Password must be at least 8 characters long.', {
      code: 'weak_password',
    });
  }

  const session = await getSession();
  if (!session?.user) {
    throw new ServiceError('You must be signed in to set an account password.', {
      code: 'unauthenticated',
      status: 401,
    });
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
    data: { has_password: true, must_change_password: false },
  });

  if (error) {
    throw toServiceError(error, 'Unable to set your account password.');
  }
}

/** Updates the currently authenticated user's password after recovery verification. */
export async function updateAccountPassword(newPassword: string): Promise<void> {
  if (newPassword.length < 8) {
    throw new ServiceError('Password must be at least 8 characters long.', {
      code: 'weak_password',
    });
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
    data: { has_password: true, must_change_password: false },
  });
  if (error) {
    throw toServiceError(error, 'Unable to update your password.');
  }
}

/**
 * Verifies the signed-in user's current (or temporary) password and updates it
 * to a new password, clearing any `must_change_password` flag.
 */
export async function changeAuthenticatedPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  if (!input.currentPassword) {
    throw new ServiceError('Please enter your current or temporary password.', {
      code: 'current_password_required',
    });
  }
  if (input.newPassword.length < 8) {
    throw new ServiceError('New password must be at least 8 characters long.', {
      code: 'weak_password',
    });
  }
  if (input.newPassword === input.currentPassword) {
    throw new ServiceError('Please choose a new password different from your current one.', {
      code: 'same_password',
    });
  }

  const session = await getSession();
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) {
    throw new ServiceError('You must be signed in to change your password.', {
      code: 'unauthenticated',
      status: 401,
    });
  }

  const supabase = getSupabaseClient();
  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email,
    password: input.currentPassword,
  });

  if (verifyError) {
    throw new ServiceError('Your current or temporary password is incorrect.', {
      code: 'invalid_current_password',
    });
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: input.newPassword,
    data: { has_password: true, must_change_password: false },
  });

  if (updateError) {
    throw toServiceError(updateError, 'Unable to update your password.');
  }
}

export async function getSession(): Promise<Session | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    throw toServiceError(error, 'Unable to retrieve session.');
  }
  return data.session;
}

export async function getCurrentUser(): Promise<User | null> {
  const session = await getSession();
  return session?.user ?? null;
}

/**
 * Fetches the profile for `userId`, or for the currently signed-in user when
 * omitted. Returns `null` if no user is signed in or no profile row exists.
 */
export async function getCurrentProfile(userId?: string): Promise<Profile | null> {
  const supabase = getSupabaseClient();
  const targetId = userId ?? (await getCurrentUser())?.id;
  if (!targetId) {
    return null;
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', targetId)
    .maybeSingle();

  if (error) {
    throw toServiceError(error, 'Unable to load user profile.');
  }

  return data;
}

/**
 * Updates editable contact fields on the current user's profile. Role and
 * consent timestamps are immutable from the client (enforced by DB trigger).
 */
export async function updateProfile(updates: ProfileUpdate): Promise<Profile> {
  const userId = await requireAuthenticatedUserId();
  const payload: ProfileUpdate = {};

  if (updates.full_name !== undefined) {
    const trimmed = updates.full_name.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      throw new ServiceError('Full name must be between 2 and 120 characters.', {
        code: 'invalid_full_name',
      });
    }
    payload.full_name = trimmed;
  }

  if (updates.address !== undefined) {
    const trimmed = updates.address.trim();
    if (trimmed.length < 5 || trimmed.length > 300) {
      throw new ServiceError('Address must be between 5 and 300 characters.', {
        code: 'invalid_address',
      });
    }
    payload.address = trimmed;
  }

  if (updates.contact_number !== undefined) {
    const phoneCheck = validatePhilippinePhoneNumber(updates.contact_number);
    if (!phoneCheck.ok) {
      throw new ServiceError(phoneCheck.error, { code: 'invalid_contact_number' });
    }
    payload.contact_number = phoneCheck.normalized;
  }

  if (Object.keys(payload).length === 0) {
    const existing = await getCurrentProfile(userId);
    if (!existing) {
      throw new ServiceError('Profile not found.', { code: 'profile_not_found' });
    }
    return existing;
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select('*')
    .single();

  if (error) {
    throw toServiceError(error, 'Unable to update profile.');
  }

  return data;
}

/**
 * Subscribes to Supabase auth session changes. Returns an unsubscribe callback.
 */
export function onAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void
): () => void {
  const supabase = getSupabaseClient();
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange(callback);

  return () => {
    subscription.unsubscribe();
  };
}

/**
 * Returns the platform-appropriate OAuth redirect URI configured in Supabase Auth.
 */
export function getOAuthRedirectUrl(): string {
  if (Platform.OS === 'web') {
    return `${getAppOrigin()}/auth-callback`;
  }
  return Linking.createURL('auth-callback');
}

/** Extracts query and fragment parameters from a Supabase OAuth or OTP callback URL. */
export function parseOAuthCallbackParams(url: string): OAuthCallbackParams {
  const hashIndex = url.indexOf('#');
  const beforeHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hashRaw = hashIndex >= 0 ? url.slice(hashIndex + 1) : '';
  const queryIndex = beforeHash.indexOf('?');
  const searchRaw = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '';

  const searchParams = new URLSearchParams(searchRaw);
  const hashParams = new URLSearchParams(hashRaw);

  return {
    code: searchParams.get('code') ?? hashParams.get('code'),
    accessToken: searchParams.get('access_token') ?? hashParams.get('access_token'),
    refreshToken: searchParams.get('refresh_token') ?? hashParams.get('refresh_token'),
    tokenHash: searchParams.get('token_hash') ?? hashParams.get('token_hash'),
    type: searchParams.get('type') ?? hashParams.get('type'),
    error: searchParams.get('error') ?? hashParams.get('error'),
    errorDescription:
      searchParams.get('error_description') ?? hashParams.get('error_description'),
  };
}

/**
 * Completes a Supabase Auth callback URL across OAuth redirects (PKCE `?code=`
 * or implicit `#access_token=`) and domain-branded email verification links
 * (`?token_hash=...&type=email|signup|email_change|magiclink|invite`).
 */
export async function completeAuthCallbackFromUrl(
  url?: string | null
): Promise<AuthCallbackCompletionResult> {
  const resolvedUrl =
    url?.trim() ||
    (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : '');

  const parsed = resolvedUrl
    ? parseOAuthCallbackParams(resolvedUrl)
    : {
        code: null,
        accessToken: null,
        refreshToken: null,
        tokenHash: null,
        type: null,
        error: null,
        errorDescription: null,
      };

  if (parsed.errorDescription?.trim() || parsed.error?.trim()) {
    if (parsed.error?.trim().toLowerCase() === 'access_denied') {
      throw new ServiceError('Social sign-in was cancelled. You can try again anytime.', {
        code: 'oauth_cancelled',
      });
    }
    throw new ServiceError(
      parsed.errorDescription?.trim() || parsed.error?.trim() || 'Social sign-in failed.',
      { code: parsed.error?.trim() || 'oauth_provider_error' }
    );
  }

  const supabase = getSupabaseClient();

  if (parsed.tokenHash) {
    const rawType = parsed.type?.trim().toLowerCase() || 'email';
    const primaryType: EmailOtpType =
      rawType === 'signup'
        ? 'email'
        : ['email', 'magiclink', 'invite', 'email_change', 'recovery'].includes(rawType)
          ? (rawType as EmailOtpType)
          : 'email';

    let { data, error } = await supabase.auth.verifyOtp({
      token_hash: parsed.tokenHash,
      type: primaryType,
    });

    if (error && rawType === 'signup') {
      const retryResult = await supabase.auth.verifyOtp({
        token_hash: parsed.tokenHash,
        type: 'signup',
      });
      data = retryResult.data;
      error = retryResult.error;
    }

    if (error) {
      const existingAfterToken = await getSession();
      if (existingAfterToken) {
        return { session: existingAfterToken, confirmedEmail: true };
      }
      throw toServiceError(
        error,
        'This verification link is invalid or has expired. Please request a new one.'
      );
    }

    const session = data.session ?? (await getSession());
    return { session, confirmedEmail: true };
  }

  // Always check whether detectSessionInUrl already stored the session on web.
  const existing = await getSession();
  if (existing) {
    return { session: existing, confirmedEmail: false };
  }

  if (parsed.code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(parsed.code);
    if (error) {
      throw toServiceError(error, 'Unable to verify social login code. Please try again.');
    }
    if (data.session) {
      return { session: data.session, confirmedEmail: false };
    }
  }

  if (parsed.accessToken && parsed.refreshToken) {
    const { data, error } = await supabase.auth.setSession({
      access_token: parsed.accessToken,
      refresh_token: parsed.refreshToken,
    });
    if (error) {
      throw toServiceError(error, 'Unable to start social login session. Please try again.');
    }
    if (data.session) {
      return { session: data.session, confirmedEmail: false };
    }
  }

  if (Platform.OS === 'web') {
    await new Promise((resolve) => setTimeout(resolve, 180));
    const retried = await getSession();
    if (retried) {
      return { session: retried, confirmedEmail: false };
    }
  }

  throw new ServiceError('Unable to complete social sign-in. Please try again.', {
    code: 'oauth_callback_failed',
  });
}

/**
 * Completes a Supabase OAuth redirect (supporting both PKCE `?code=` and
 * implicit `#access_token=` fragments) without double-exchanging Web sessions.
 */
export async function completeOAuthFromUrl(url?: string | null): Promise<Session> {
  const result = await completeAuthCallbackFromUrl(url);
  if (!result.session) {
    throw new ServiceError('Email verified! Please sign in to continue.', {
      code: 'email_confirmed_no_session',
    });
  }
  return result.session;
}

function mapOAuthStartError(error: unknown, _provider: OAuthProvider): ServiceError {
  const mapped = toServiceError(error, 'Unable to start Google sign-in.');
  const lower = mapped.message.toLowerCase();
  if (lower.includes('not enabled') || lower.includes('unsupported provider')) {
    return new ServiceError(
      'Google sign-in is not enabled yet in Supabase Authentication Providers.',
      { code: 'oauth_provider_disabled', status: mapped.status }
    );
  }
  return mapped;
}

/**
 * Signs in with a Google ID token obtained natively on Android/iOS or via
 * Google Identity Services (GIS) on Web without redirecting through `*.supabase.co`.
 */
export async function signInWithGoogleIdToken(
  idToken: string,
  nonce?: string
): Promise<OAuthSignInResult> {
  const trimmedToken = idToken.trim();
  if (!trimmedToken) {
    throw new ServiceError('Google sign-in did not return an ID token.', {
      code: 'google_missing_id_token',
    });
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: trimmedToken,
    ...(nonce ? { nonce } : {}),
  });

  if (error || !data.session) {
    throw mapOAuthStartError(error ?? new Error('Unable to sign in with Google.'), 'google');
  }

  const profile = await getCurrentProfile(data.session.user.id);
  return {
    status: 'authenticated',
    session: data.session,
    user: data.session.user,
    profile,
  };
}

/**
 * Starts Google OAuth via Supabase Auth across Web, Android, and iOS.
 */
export async function signInWithOAuthProvider(
  provider: OAuthProvider = 'google'
): Promise<OAuthSignInResult> {
  const isWeb = Platform.OS === 'web';
  const supabase = getSupabaseClient();

  if (!isWeb && provider === 'google') {
    const nativeResult = await tryNativeGoogleSignIn();
    if (nativeResult?.status === 'cancelled') {
      return { status: 'cancelled' };
    }
    if (nativeResult?.status === 'id_token') {
      return signInWithGoogleIdToken(nativeResult.idToken);
    }
  }

  const redirectTo = getOAuthRedirectUrl();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: !isWeb,
      queryParams: { prompt: 'select_account' },
    },
  });

  if (error) {
    throw mapOAuthStartError(error, provider);
  }

  if (isWeb) {
    return { status: 'redirecting' };
  }

  if (!data?.url) {
    throw new ServiceError('Authentication provider did not return a sign-in URL.', {
      code: 'oauth_missing_url',
    });
  }

  const browserResult = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (browserResult.type === 'cancel' || browserResult.type === 'dismiss') {
    return { status: 'cancelled' };
  }
  if (browserResult.type !== 'success' || !browserResult.url) {
    throw new ServiceError('Social sign-in did not complete. Please try again.', {
      code: 'oauth_incomplete',
    });
  }

  const session = await completeOAuthFromUrl(browserResult.url);
  const profile = await getCurrentProfile(session.user.id);

  return {
    status: 'authenticated',
    session,
    user: session.user,
    profile,
  };
}

/**
 * Completes resident registration for an authenticated OAuth user by saving
 * full name, Philippine PSGC address/barangay, phone, and RA 10173 consent.
 */
export async function completeOAuthProfile(
  input: CompleteOAuthProfileInput
): Promise<Profile> {
  const validated = validateResidentDetailsInput(input);
  const supabase = getSupabaseClient();

  const { data, error } = await supabase.rpc('complete_oauth_profile', {
    p_full_name: validated.fullName,
    p_address: validated.address,
    p_contact_number: validated.contactNumber,
    p_barangay_code: validated.barangayCode,
    p_barangay_name: validated.barangayName,
    p_city_municipality: validated.cityMunicipality,
    p_province: validated.province,
    p_region: validated.region,
    p_privacy_consent_accepted: true,
  });

  if (error || !data) {
    throw toServiceError(error, 'Unable to save your resident profile.');
  }

  return data;
}

/** Extracts display metadata from a Supabase OAuth user for profile onboarding. */
export function getOAuthUserSummary(user: User | null): {
  providerLabel: string;
  suggestedFullName: string;
  email: string | null;
} {
  if (!user) {
    return {
      providerLabel: 'Social Account',
      suggestedFullName: '',
      email: null,
    };
  }

  const rawProvider =
    typeof user.app_metadata?.provider === 'string'
      ? user.app_metadata.provider.toLowerCase()
      : '';
  const providerLabel = rawProvider === 'google' ? 'Google' : 'Google Account';

  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const nameCandidate =
    typeof metadata.full_name === 'string' && metadata.full_name.trim()
      ? metadata.full_name.trim()
      : typeof metadata.name === 'string' && metadata.name.trim()
        ? metadata.name.trim()
        : '';

  const email = user.email?.trim() || null;

  return {
    providerLabel,
    suggestedFullName: nameCandidate,
    email,
  };
}
