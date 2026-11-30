export type NativeGoogleSignInResult =
  | { status: 'cancelled' }
  | { status: 'id_token'; idToken: string };

/** Web stub: browser flows use Supabase's standard Google OAuth redirect. */
export function isNativeGoogleSignInConfigured(): boolean {
  return false;
}

/** Web stub: returns `null` so `authService` proceeds with browser OAuth. */
export async function tryNativeGoogleSignIn(): Promise<NativeGoogleSignInResult | null> {
  return null;
}

/** Web stub: no native Google Sign-In session to clear. */
export async function signOutNativeGoogle(): Promise<void> {}
