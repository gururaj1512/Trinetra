import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type Permission, type User } from './api';

interface Session {
  user: User | null; ready: boolean;
  can: (permission: Permission) => boolean;
  signIn: (email: string, password: string) => Promise<User>;
  register: (details: { name: string; email: string; password: string; phone: string | null }) => Promise<User>;
  signOut: () => Promise<void>;
  setUser: (user: User | null) => void;
}
const Context = createContext<Session | null>(null);
const LISTS = [['case', 'lost-found-reports'], ['incident', 'problem-reports']] as const;
const SINGLE = [['sos', 'sos'], ['call', 'doctor-call'], ['family', 'family-token']] as const;

/** Move records made on this device before signing in to the account, then forget their private codes here. */
async function claimRecords() {
  const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
  const found = [
    ...LISTS.flatMap(([kind, key]) => ((read(key) ?? []) as { token: string }[]).map(({ token }) => ({ kind, token }))),
    ...SINGLE.map(([kind, key]) => { const value = read(key); return { kind, token: typeof value === 'string' ? value : value?.token }; }),
  ].filter((item) => item.token);
  if (!found.length) return;
  await api('/me/claim', { json: found.slice(0, 30) });
  for (const [, key] of [...LISTS, ...SINGLE]) localStorage.removeItem(key);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    api<{ user: User | null }>('/session').then((s) => setUser(s.user)).catch(() => {}).finally(() => setReady(true));
  }, []);
  const enter = useCallback(async (path: string, json: object) => {
    const { user: found } = await api<{ user: User }>(path, { json });
    if (found.role === 'pilgrim') await claimRecords().catch(() => {}); // they stay on the device and can be used there
    setUser(found);
    return found;
  }, []);
  const value = useMemo<Session>(() => ({
    user, ready, setUser,
    can: (permission) => Boolean(user && !user.must_change_password && user.permissions.includes(permission)),
    signIn: (email, password) => enter('/session', { email, password }),
    register: (details) => enter('/account', details),
    signOut: async () => { await api('/session', { method: 'DELETE' }); setUser(null); },
  }), [user, ready, enter]);
  return <Context value={value}>{children}</Context>;
}

export function useSession(): Session {
  const session = use(Context);
  if (!session) throw new Error('SessionProvider is missing');
  return session;
}
