import { ServiceError } from './supabase';

export type NativeGoogleSignInResult =
  | { status: 'cancelled' }
  | { status: 'id_token'; idToken: string };

type GoogleSigninModule = typeof import('@react-native-google-signin/google-signin');

let cachedModule: GoogleSigninModule | null = null;
let configuredClientKey: string | null = null;

function getGoogleWebClientId(): string {
  return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? '';
}

function getGoogleIosClientId(): string {
  return process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() ?? '';
}

/**
 * Returns `true` when `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is set so native
 * Android/iOS builds can present the in-app Google Account Picker sheet.
 */
export function isNativeGoogleSignInConfigured(): boolean {
  return Boolean(getGoogleWebClientId());
}

async function loadGoogleSigninModule(): Promise<GoogleSigninModule | null> {
  if (cachedModule) {
    return cachedModule;
  }

  try {
    const mod = await import('@react-native-google-signin/google-signin');
    if (!mod?.GoogleSignin || typeof mod.GoogleSignin.signIn !== 'function') {
      return null;
    }
    cachedModule = mod;
    return mod;
  } catch {
    // Graceful fallback when running in Expo Go or an environment without the native module.
    return null;
  }
}

function ensureConfigured(mod: GoogleSigninModule, webClientId: string, iosClientId: string): void {
  const key = `${webClientId}|${iosClientId}`;
  if (configuredClientKey === key) {
    return;
  }

  mod.GoogleSignin.configure({
    webClientId,
    ...(iosClientId ? { iosClientId } : {}),
    offlineAccess: false,
  });
  configuredClientKey = key;
}

/**
 * Opens the native Google Account Selection Sheet on Android/iOS and returns a
 * Google ID token for `supabase.auth.signInWithIdToken`, or `null` to allow
 * graceful fallback to browser OAuth if unconfigured or unavailable.
 */
export async function tryNativeGoogleSignIn(): Promise<NativeGoogleSignInResult | null> {
  const webClientId = getGoogleWebClientId();
  if (!webClientId) {
    return null;
  }

  const mod = await loadGoogleSigninModule();
  if (!mod) {
    return null;
  }

  const iosClientId = getGoogleIosClientId();
  const { GoogleSignin, isSuccessResponse, isErrorWithCode, statusCodes } = mod;

  try {
    ensureConfigured(mod, webClientId, iosClientId);
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

    // Clear previous cached Google account selection so the user always sees the account picker sheet.
    await GoogleSignin.signOut().catch(() => {});

    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) {
      return { status: 'cancelled' };
    }

    const idToken = response.data.idToken?.trim();
    if (!idToken) {
      throw new ServiceError(
        'Google Sign-In did not return an ID token. Check your Web Client ID configuration.',
        { code: 'google_missing_id_token' }
      );
    }

    return { status: 'id_token', idToken };
  } catch (error) {
    if (error instanceof ServiceError) {
      throw error;
    }

    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) {
        return { status: 'cancelled' };
      }
      if (error.code === statusCodes.IN_PROGRESS) {
        throw new ServiceError(
          'Google Sign-In is already open. Please finish selecting your account.',
          { code: 'google_in_progress', cause: error }
        );
      }
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        return null;
      }

      const rawCode = String(error.code ?? '');
      const rawMsg = error.message ?? '';
      if (rawCode === '10' || /developer_error/i.test(rawMsg)) {
        throw new ServiceError(
          'Native Google Sign-In configuration mismatch (code 10). Confirm your Android OAuth Client ID, package name (ph.gov.barangay.docudash), and keystore SHA-1 in Google Cloud Console.',
          { code: 'google_developer_error', cause: error }
        );
      }
    }

    const message = error instanceof Error ? error.message : '';
    if (/RNGoogleSignin|native module|TurboModuleRegistry/i.test(message)) {
      return null;
    }

    throw new ServiceError(
      message || 'Unable to sign in with Google right now. Please try again.',
      { code: 'google_native_signin_failed', cause: error }
    );
  }
}

/** Signs out the cached native Google account silently on app logout. */
export async function signOutNativeGoogle(): Promise<void> {
  if (!isNativeGoogleSignInConfigured() || !cachedModule) {
    return;
  }
  await cachedModule.GoogleSignin.signOut().catch(() => {});
}
