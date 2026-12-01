import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

export interface UseLiveSyncOptions {
  /** Toggle live syncing on/off (e.g. while waiting for an entity ID). */
  enabled?: boolean;
  /** Silent background fetch callback. Must handle its own errors gracefully or throw. */
  onSync: () => Promise<void> | void;
  /**
   * Optional Realtime subscription factory from `services/*`.
   * Invoke `notify()` whenever a Realtime event arrives; return an unsubscribe callback.
   */
  subscribe?: (notify: () => void) => () => void;
  /** Foreground fallback refresh interval in ms (default: 12000). Set <= 0 to disable. */
  intervalMs?: number;
  /** Coalesce bursty Realtime updates in ms (default: 350). */
  debounceMs?: number;
}

export interface UseLiveSyncResult {
  /** Timestamp of the most recent completed background or foreground sync. */
  lastSyncedAt: Date | null;
  /** Call after an initial or manual load to record a fresh sync timestamp. */
  markSynced: () => void;
}

/**
 * Keeps Barangay Admin and App Manager views live-updating without manual refresh:
 * 1. Subscribes to Supabase Realtime channels (via `services/*`) with debounced resync.
 * 2. Resyncs automatically when returning to the screen (`useFocusEffect`), returning from
 *    background (`AppState`), or focusing / restoring browser tab visibility (`visibilitychange`).
 * 3. Runs a lightweight foreground polling fallback so dropped WebSockets or firewalls
 *    never leave staff or manager dashboards stale.
 */
export function useLiveSync({
  enabled = true,
  onSync,
  subscribe,
  intervalMs = 12000,
  debounceMs = 350,
}: UseLiveSyncOptions): UseLiveSyncResult {
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const onSyncRef = useRef(onSync);
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);
  const mountedRef = useRef(true);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAttemptAtRef = useRef<number>(Date.now());

  useEffect(() => {
    onSyncRef.current = onSync;
  }, [onSync]);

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

  const runSync = useCallback(async () => {
    if (!enabled || !mountedRef.current) return;
    if (inFlightRef.current) {
      queuedRef.current = true;
      return;
    }

    inFlightRef.current = true;
    lastAttemptAtRef.current = Date.now();
    try {
      await onSyncRef.current();
      if (mountedRef.current) {
        setLastSyncedAt(new Date());
      }
    } catch {
      // Errors are surfaced by the caller's own state handler.
    } finally {
      inFlightRef.current = false;
      if (queuedRef.current && mountedRef.current) {
        queuedRef.current = false;
        if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = setTimeout(() => {
          void runSync();
        }, Math.max(debounceMs, 150));
      }
    }
  }, [debounceMs, enabled]);

  const scheduleDebouncedSync = useCallback(() => {
    if (!enabled || !mountedRef.current) return;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void runSync();
    }, debounceMs);
  }, [debounceMs, enabled, runSync]);

  // 1. Realtime channel subscription
  useEffect(() => {
    if (!enabled || !subscribe) return;
    const unsubscribe = subscribe(scheduleDebouncedSync);
    return () => {
      unsubscribe();
    };
  }, [enabled, subscribe, scheduleDebouncedSync]);

  // 2. Resync when navigating back to this screen
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      if (Date.now() - lastAttemptAtRef.current < 1500) {
        return;
      }
      void runSync();
    }, [enabled, runSync])
  );

  // 3. Resync on app foreground / tab focus / network reconnect
  useEffect(() => {
    if (!enabled) return;

    if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof window !== 'undefined') {
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          void runSync();
        }
      };
      const handleFocus = () => {
        void runSync();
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
        void runSync();
      }
    });
    return () => sub.remove();
  }, [enabled, runSync]);

  // 4. Lightweight foreground polling fallback in case Realtime WebSocket drops
  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;

    const timer = setInterval(() => {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        if (document.visibilityState === 'hidden') return;
      } else if (AppState.currentState !== 'active') {
        return;
      }
      void runSync();
    }, intervalMs);

    return () => clearInterval(timer);
  }, [enabled, intervalMs, runSync]);

  const markSynced = useCallback(() => {
    lastAttemptAtRef.current = Date.now();
    if (mountedRef.current) {
      setLastSyncedAt(new Date());
    }
  }, []);

  return { lastSyncedAt, markSynced };
}
