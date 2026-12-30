import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, messageOf } from './api.ts';
import { useAuth } from './auth.tsx';
import { metresBetween, watchMe, type Spot } from './geo.ts';

/** Location sharing runs for the whole app, so it goes on while the person opens other pages. */
interface Sharing {
  family: boolean;
  ambulanceId: number | null;
  error: string;
  shareWithFamily: (on: boolean) => Promise<void>;
  shareAsAmbulance: (id: number | null) => void;
}

const SharingContext = createContext<Sharing | null>(null);
const MIN_GAP_MS = 15000;
const MIN_MOVE_M = 15;

function useSender(path: string | null, onError: (message: string) => void) {
  useEffect(() => {
    if (!path) return;
    let last: { spot: Spot; at: number } | null = null;
    return watchMe((spot) => {
      const waited = last ? Date.now() - last.at : Infinity;
      const moved = last ? metresBetween(last.spot, spot) : Infinity;
      if (waited < MIN_GAP_MS || (moved < MIN_MOVE_M && waited < 4 * MIN_GAP_MS)) return;
      last = { spot, at: Date.now() };
      api(path, { method: 'PUT', json: spot })
        .then(() => onError(''))
        .catch((error) => onError(messageOf(error)));
    }, onError);
  }, [path, onError]);
}

export function SharingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // The choice belongs to one account, so another person on the same device starts with sharing off.
  const key = user ? `share-family-${user.id}` : '';
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [ambulanceId, shareAsAmbulance] = useState<number | null>(null);
  const [error, setError] = useState('');
  const family = Boolean(key) && (choice[key] ?? localStorage.getItem(key) === 'on');
  const crew = user && user.role !== 'pilgrim' ? ambulanceId : null;

  useSender(family ? '/family/location' : null, setError);
  useSender(crew ? `/medical/ambulances/${crew}/position` : null, setError);

  const value = useMemo(
    () => ({
      family,
      ambulanceId: crew,
      error,
      shareAsAmbulance,
      shareWithFamily: async (on: boolean) => {
        localStorage.setItem(key, on ? 'on' : 'off');
        setChoice((old) => ({ ...old, [key]: on }));
        setError('');
        if (!on) await api('/family/location', { method: 'DELETE' });
      },
    }),
    [family, crew, error, key],
  );
  return <SharingContext value={value}>{children}</SharingContext>;
}

export function useSharing(): Sharing {
  const sharing = use(SharingContext);
  if (!sharing) throw new Error('SharingProvider is missing');
  return sharing;
}
