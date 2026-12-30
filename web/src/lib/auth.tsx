import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { api } from './api.ts';
import { connect, disconnect } from './live.ts';
import type { User } from './types.ts';

interface Auth {
  user: User | null;
  loading: boolean;
  setUser: (user: User | null) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<User>('/auth/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const id = user?.id;
  useEffect(() => {
    if (id === undefined) return;
    connect();
    return disconnect;
  }, [id]);

  const signOut = async () => {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  };
  return <AuthContext value={{ user, loading, setUser, signOut }}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = use(AuthContext);
  if (!auth) throw new Error('AuthProvider is missing');
  return auth;
}
