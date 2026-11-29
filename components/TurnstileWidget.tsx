export interface TurnstileWidgetProps {
  siteKey: string;
  theme: 'light' | 'dark';
  disabled?: boolean;
  onToken: (token: string) => void;
  onExpired: () => void;
  onError: (message: string, errorCode?: string) => void;
}

/**
 * Native stub for Cloudflare Turnstile. Android and iOS automatically use the
 * built-in server-verified HMAC challenge in `BotProtectionField`.
 */
export function TurnstileWidget(_props: TurnstileWidgetProps): null {
  return null;
}
