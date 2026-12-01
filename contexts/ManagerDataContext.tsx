import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, Platform } from 'react-native';

import {
  getManagerDashboard,
  subscribeToManagerLiveUpdates,
} from '@/services/managerService';
import { toServiceError } from '@/services/supabase';
import type { AppManagerDashboardResponse } from '@/types/database';

export interface ManagerDataContextValue {
  data: AppManagerDashboardResponse | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastSyncedAt: Date | null;
  isLive: boolean;
  refresh: (options?: { silent?: boolean; background?: boolean }) => Promise<void>;
}

const ManagerDataContext = createContext<ManagerDataContextValue | null>(null);
const LIVE_POLL_INTERVAL_MS = 12000;
const REALTIME_DEBOUNCE_MS = 350;

export function useManagerData(): ManagerDataContextValue {
  const value = use(ManagerDataContext);
  if (!value) {
    throw new Error('useManagerData must be used inside <ManagerDataProvider>.');
  }
  return value;
}

export function ManagerDataProvider({ children }: PropsWithChildren) {
  const [data, setData] = useState<AppManagerDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const queuedBackgroundRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, []);

  const refresh = useCallback(
    async (options: { silent?: boolean; background?: boolean } = {}) => {
      const isBackground = Boolean(options.background);
      if (inFlightRef.current) {
        if (isBackground) {
          queuedBackgroundRef.current = true;
        }
        return;
      }

      inFlightRef.current = true;
      if (!isBackground) {
        if (options.silent) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
        setError(null);
      }

      try {
        const res = await getManagerDashboard();
        if (!mountedRef.current) return;
        setData(res);
        setError(null);
        setLastSyncedAt(new Date());
      } catch (err) {
        if (!mountedRef.current) return;
        if (!isBackground) {
          setError(toServiceError(err, 'Unable to refresh App Manager dashboard.').message);
        }
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
        if (queuedBackgroundRef.current && mountedRef.current) {
          queuedBackgroundRef.current = false;
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = setTimeout(() => {
            debounceTimerRef.current = null;
            void refresh({ background: true });
          }, REALTIME_DEBOUNCE_MS);
        }
      }
    },
    []
  );

  // Initial load (loading already starts as true; no synchronous setState in effect)
  useEffect(() => {
    let active = true;
    inFlightRef.current = true;
    void getManagerDashboard()
      .then((res) => {
        if (!active || !mountedRef.current) return;
        setData(res);
        setError(null);
        setLastSyncedAt(new Date());
      })
      .catch((err) => {
        if (!active || !mountedRef.current) return;
        setError(toServiceError(err, 'Unable to load App Manager dashboard.').message);
      })
      .finally(() => {
        inFlightRef.current = false;
        if (active && mountedRef.current) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Realtime subscription across platform tables
  useEffect(() => {
    const scheduleRefresh = () => {
      if (!mountedRef.current) return;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void refresh({ background: true });
      }, REALTIME_DEBOUNCE_MS);
    };

    const unsubscribe = subscribeToManagerLiveUpdates(scheduleRefresh);
    return () => {
      unsubscribe();
    };
  }, [refresh]);

  // Foreground / window visibility / network reconnect live sync
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof window !== 'undefined') {
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          void refresh({ background: true });
        }
      };
      const handleFocus = () => {
        void refresh({ background: true });
      };
      document.addEventListener('visibilitychange', handleVisibility);
      window.addEventListener('focus', handleFocus);
      window.addEventListener('online', handleFocus);
      return () => {
        document.removeEventListener('visibilitychange', handleVisibility);
        window.removeEventListener('focus', handleFocus);
        window.removeEventListener('online', handleFocus);
      };
    }

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh({ background: true });
      }
    });
    return () => sub.remove();
  }, [refresh]);

  // Foreground fallback polling interval so stale dashboards recover automatically
  useEffect(() => {
    const timer = setInterval(() => {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        if (document.visibilityState === 'hidden') return;
      } else if (AppState.currentState !== 'active') {
        return;
      }
      void refresh({ background: true });
    }, LIVE_POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [refresh]);

  return (
    <ManagerDataContext.Provider
      value={{
        data,
        loading,
        refreshing,
        error,
        lastSyncedAt,
        isLive: true,
        refresh,
      }}
    >
      {children}
    </ManagerDataContext.Provider>
  );
}
