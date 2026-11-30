import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import {
  completeOAuthProfile,
  deleteAccount as deleteAccountService,
  getCurrentProfile,
  getSession,
  isAdminRole,
  isAppManagerEmail,
  isRecoveryUrl,
  isStaffRole,
  login,
  logout,
  onAuthStateChange,
  register,
  signInWithGoogleIdToken as signInWithGoogleIdTokenService,
  signInWithOAuthProvider,
  updateProfile as updateProfileService,
  type CompleteOAuthProfileInput,
  type LoginInput,
  type LoginResult,
  type OAuthSignInResult,
  type RegisterInput,
  type RegisterResult,
} from '@/services/authService';
import { cancelAllDocuDashNotifications } from '@/services/notificationService';
import { isSupabaseConfigured, toServiceError } from '@/services/supabase';
import type { DeleteAccountResponse, OAuthProvider, Profile, ProfileUpdate } from '@/types/database';

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  needsProfileOnboarding: boolean;
  isPasswordRecovery: boolean;
  isAppManager: boolean;
  isStaff: boolean;
  isAdmin: boolean;
  configError: string | null;
  signIn: (input: LoginInput) => Promise<LoginResult>;
  signUp: (input: RegisterInput) => Promise<RegisterResult>;
  signInWithOAuth: (provider: OAuthProvider) => Promise<OAuthSignInResult>;
  signInWithGoogleIdToken: (idToken: string, nonce?: string) => Promise<OAuthSignInResult>;
  syncOAuthSession: (
    nextSession: Session
  ) => Promise<{ profile: Profile | null; isAppManager: boolean }>;
  completeOAuthOnboarding: (input: CompleteOAuthProfileInput) => Promise<Profile>;
  signOut: () => Promise<void>;
  deleteAccount: (confirmation: string) => Promise<DeleteAccountResponse>;
  refreshProfile: () => Promise<Profile | null>;
  updateProfile: (updates: ProfileUpdate) => Promise<Profile>;
  markPasswordRecovery: () => void;
  clearPasswordRecovery: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return value;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => isRecoveryUrl());
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [configError] = useState<string | null>(
    isSupabaseConfigured
      ? null
      : 'Supabase environment variables are not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.'
  );

  const syncCounterRef = useRef(0);

  const loadSessionAndProfile = useCallback(async (nextSession: Session | null) => {
    const requestId = ++syncCounterRef.current;

    if (!nextSession?.user) {
      setSession(null);
      setProfile(null);
      setIsLoading(false);
      return;
    }

    try {
      const loadedProfile = await getCurrentProfile(nextSession.user.id);
      if (syncCounterRef.current !== requestId) return;
      setSession(nextSession);
      setProfile(loadedProfile);
    } catch {
      if (syncCounterRef.current !== requestId) return;
      setSession(nextSession);
      setProfile(null);
    } finally {
      if (syncCounterRef.current === requestId) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return;
    }

    let isActive = true;

    void (async () => {
      try {
        const initialSession = await getSession();
        if (!isActive) return;
        await loadSessionAndProfile(initialSession);
      } catch {
        if (!isActive) return;
        setSession(null);
        setProfile(null);
        setIsLoading(false);
      }
    })();

    const unsubscribe = onAuthStateChange((event, nextSession) => {
      if (!isActive) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
      }
      void loadSessionAndProfile(nextSession);
    });

    return () => {
      isActive = false;
      unsubscribe();
    };
  }, [loadSessionAndProfile]);

  const signIn = useCallback(async (input: LoginInput): Promise<LoginResult> => {
    const result = await login(input);
    setSession(result.session);
    setProfile(result.profile);
    return result;
  }, []);

  const signUp = useCallback(
    async (input: RegisterInput): Promise<RegisterResult> => {
      const result = await register(input);
      if (result.session) {
        await loadSessionAndProfile(result.session);
      }
      return result;
    },
    [loadSessionAndProfile]
  );

  const signInWithOAuth = useCallback(
    async (provider: OAuthProvider): Promise<OAuthSignInResult> => {
      const result = await signInWithOAuthProvider(provider);
      if (result.status === 'authenticated') {
        syncCounterRef.current += 1;
        setSession(result.session);
        setProfile(result.profile);
        setIsLoading(false);
      }
      return result;
    },
    []
  );

  const signInWithGoogleIdToken = useCallback(
    async (idToken: string, nonce?: string): Promise<OAuthSignInResult> => {
      const result = await signInWithGoogleIdTokenService(idToken, nonce);
      if (result.status === 'authenticated') {
        syncCounterRef.current += 1;
        setSession(result.session);
        setProfile(result.profile);
        setIsLoading(false);
      }
      return result;
    },
    []
  );

  const syncOAuthSession = useCallback(
    async (
      nextSession: Session
    ): Promise<{ profile: Profile | null; isAppManager: boolean }> => {
      const requestId = ++syncCounterRef.current;
      const loadedProfile = await getCurrentProfile(nextSession.user.id);
      if (syncCounterRef.current === requestId) {
        setSession(nextSession);
        setProfile(loadedProfile);
        setIsLoading(false);
      }
      return {
        profile: loadedProfile,
        isAppManager: isAppManagerEmail(nextSession.user.email),
      };
    },
    []
  );

  const completeOAuthOnboarding = useCallback(
    async (input: CompleteOAuthProfileInput): Promise<Profile> => {
      const created = await completeOAuthProfile(input);
      syncCounterRef.current += 1;
      setProfile(created);
      return created;
    },
    []
  );

  const signOut = useCallback(async (): Promise<void> => {
    await logout();
    await cancelAllDocuDashNotifications().catch(() => {});
    setIsPasswordRecovery(false);
    setSession(null);
    setProfile(null);
  }, []);

  const deleteAccount = useCallback(
    async (confirmation: string): Promise<DeleteAccountResponse> => {
      const result = await deleteAccountService(confirmation);
      await cancelAllDocuDashNotifications().catch(() => {});
      setIsPasswordRecovery(false);
      setSession(null);
      setProfile(null);
      return result;
    },
    []
  );

  const refreshProfile = useCallback(async (): Promise<Profile | null> => {
    if (!session?.user) {
      setProfile(null);
      return null;
    }
    try {
      const latest = await getCurrentProfile(session.user.id);
      setProfile(latest);
      return latest;
    } catch (error) {
      throw toServiceError(error, 'Unable to refresh profile.');
    }
  }, [session]);

  const updateProfile = useCallback(async (updates: ProfileUpdate): Promise<Profile> => {
    const updated = await updateProfileService(updates);
    setProfile(updated);
    return updated;
  }, []);

  const markPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(true);
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  const user = session?.user ?? null;
  const isAppManager = Boolean(session && user && isAppManagerEmail(user.email));
  const isAuthenticated = Boolean(session && user && (profile || isAppManager));
  const needsProfileOnboarding = Boolean(session && user && !profile && !isAppManager);
  const isStaff = !isAppManager && isStaffRole(profile?.role);
  const isAdmin = !isAppManager && isAdminRole(profile?.role);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        isLoading,
        isAuthenticated,
        needsProfileOnboarding,
        isPasswordRecovery,
        isAppManager,
        isStaff,
        isAdmin,
        configError,
        signIn,
        signUp,
        signInWithOAuth,
        signInWithGoogleIdToken,
        syncOAuthSession,
        completeOAuthOnboarding,
        signOut,
        deleteAccount,
        refreshProfile,
        updateProfile,
        markPasswordRecovery,
        clearPasswordRecovery,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
