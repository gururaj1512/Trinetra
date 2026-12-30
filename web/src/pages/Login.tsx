import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Card, Field, Notice, Page } from '../components/ui';
import type { Role } from '../lib/api';
import { useAction } from '../lib/hooks';
import { useSession } from '../lib/session';

export default function Login() {
  const session = useSession();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [role, setRole] = useState<Role>(from?.startsWith('/medical') ? 'medical' : 'admin');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  if (session.role) return <Navigate to={from ?? (session.role === 'admin' ? '/monitoring' : '/medical')} replace />;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => session.signIn(role, password));
  };
  return (
    <Page title="Staff sign-in" lead="For control room and medical staff. Pilgrims do not need an account.">
      <Card className="max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Role">
            <select className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="admin">Control room</option><option value="medical">Medical team</option>
            </select>
          </Field>
          <Field label="Password">
            <input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <Notice kind="error">{error}</Notice>}
          <button className="btn btn-primary w-full" disabled={busy}>Sign in</button>
        </form>
      </Card>
    </Page>
  );
}
