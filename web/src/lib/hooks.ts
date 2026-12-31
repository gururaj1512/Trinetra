import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type EventInfo } from './api';

/** Load a path now and, with `every`, again on a timer while the tab is visible. */
export function useApi<T>(path: string | null, every = 0, headers?: Record<string, string>) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>(
    { path: null, data: null, error: null });
  const [version, setVersion] = useState(0);
  const headerKey = JSON.stringify(headers ?? {});

  useEffect(() => {
    if (!path) return;
    const control = new AbortController();
    let timer = 0;
    const load = async () => {
      if (!document.hidden) {
        try {
          const data = await api<T>(path, { headers: JSON.parse(headerKey), signal: control.signal });
          if (!control.signal.aborted) setState({ path, data, error: null });
        } catch (error) {
          if (!control.signal.aborted) {
            setState((old) => ({ path, data: old.path === path ? old.data : null, error: (error as Error).message }));
          }
        }
      }
      if (every && !control.signal.aborted) timer = window.setTimeout(load, every);
    };
    void load();
    return () => {
      control.abort();
      window.clearTimeout(timer);
    };
  }, [path, every, headerKey, version]);

  const current = path !== null && state.path === path;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: path !== null && !current,
    reload: useCallback(() => setVersion((n) => n + 1), []),
  };
}

/** Run an action with busy and error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (problem) {
      setError((problem as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

export interface Position { lat: number; lon: number; accuracy: number }

const POSITION_ERRORS: Record<number, string> = {
  1: 'Location permission was refused. You can choose the place on the map.',
  2: 'Your location is not available right now. You can choose the place on the map.',
  3: 'Finding your location took too long. Try again, or choose the place on the map.',
};

export const locate = () => new Promise<Position>((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('This browser cannot find your location.'));
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }),
    (error) => reject(new Error(POSITION_ERRORS[error.code])),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 15000 },
  );
});

/** Send positions to `onMove` while active, at most every 10 seconds to save battery. */
export function useWatchPosition(active: boolean, onMove: (position: Position) => void) {
  const [error, setError] = useState<string | null>(null);
  const callback = useRef(onMove);
  useEffect(() => { callback.current = onMove; });
  useEffect(() => {
    if (!active || !navigator.geolocation) return;
    let last = 0;
    const id = navigator.geolocation.watchPosition(({ coords }) => {
      setError(null);
      if (Date.now() - last < 10_000) return;
      last = Date.now();
      callback.current({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy });
    }, (problem) => setError(POSITION_ERRORS[problem.code]), { enableHighAccuracy: true, maximumAge: 10_000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);
  return active ? error : null;
}

export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial;
    } catch {
      return initial;
    }
  });
  const save = useCallback((next: T) => {
    setValue(next);
    try {
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch { /* private browsing: keep it for this visit only */ }
  }, [key]);
  return [value, save] as const;
}

export const DEFAULT_EVENT: EventInfo = {
  name: 'Mahakumbh, Prayagraj', lat: 25.4222, lon: 81.8923, assistant: 'built-in', max_upload_mb: 100, demo: false,
  traffic: false, registration: true,
};
export const useEvent = () => useApi<EventInfo>('/event').data ?? DEFAULT_EVENT;
