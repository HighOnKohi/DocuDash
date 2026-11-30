export interface GoogleWebSignInButtonProps {
  mode: 'signin' | 'signup';
  autoPrompt?: boolean;
  onCredential: (idToken: string, nonce?: string) => void;
  onError?: (message: string) => void;
  onUnavailable?: () => void;
}

/** Native stub: Google Identity Services runs only on Web. */
export function isWebGoogleGisConfigured(): boolean {
  return false;
}

/** Native stub: returns null on Android/iOS (uses native Google Sign-In instead). */
export function GoogleWebSignInButton(_props: GoogleWebSignInButtonProps) {
  return null;
}
