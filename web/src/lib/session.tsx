import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loading } from '../components/ui';
import { api, type Role } from './api';

interface Session {
  role: Role | null; ready: boolean;
  signIn: (role: Role, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}
const Context = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    api<{ role: Role | null }>('/session').then((s) => setRole(s.role)).catch(() => {}).finally(() => setReady(true));
  }, []);
  return (
    <Context value={{
      role, ready,
      signIn: async (wanted, password) => {
        setRole((await api<{ role: Role }>('/session', { json: { role: wanted, password } })).role);
      },
      signOut: async () => {
        await api('/session', { method: 'DELETE' });
        setRole(null);
      },
    }}>
      {children}
    </Context>
  );
}

export function useSession(): Session {
  const session = use(Context);
  if (!session) throw new Error('SessionProvider is missing');
  return session;
}

/** Admins can open every staff page. The server enforces the same rule. */
export function Staff({ role: needed, children }: { role: Role; children: ReactNode }) {
  const { role, ready } = useSession();
  const { pathname, search } = useLocation();
  if (!ready) return <Loading />;
  if (role === 'admin' || role === needed) return children;
  return <Navigate to="/login" state={{ from: pathname + search }} replace />;
}
