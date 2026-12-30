import { useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Button, ErrorNote, Field, Page, useAction } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { useI18n } from '../lib/i18n.tsx';
import type { User } from '../lib/types.ts';

export default function Login() {
  const { t } = useI18n();
  const { user, setUser } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const [isNew, setIsNew] = useState(false);
  const { busy, error, setError, run } = useAction();

  if (user) return <Navigate to={from} replace />;

  const submit = (data: FormData) =>
    run(async () => setUser(await api<User>(isNew ? '/auth/register' : '/auth/login', { json: Object.fromEntries(data) })));

  return (
    <Page title={t(isNew ? 'Create an account' : 'Sign in')}>
      <form
        className="card max-w-md space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(new FormData(event.currentTarget));
        }}
      >
        {isNew && (
          <>
            <Field label={t('Name')}>
              <input name="name" required maxLength={80} autoComplete="name" className="field" />
            </Field>
            <Field label={t('Phone (optional)')} hint={t('Shown to your family group and to the ambulance crew.')}>
              <input name="phone" type="tel" pattern="[0-9+ \-]*" maxLength={20} autoComplete="tel" className="field" />
            </Field>
          </>
        )}
        <Field label={t('Email')}>
          <input name="email" type="email" required autoComplete="email" className="field" />
        </Field>
        <Field label={t('Password')} hint={isNew ? t('At least 8 characters.') : undefined}>
          <input
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete={isNew ? 'new-password' : 'current-password'}
            className="field"
          />
        </Field>
        <ErrorNote message={error && t(error)} />
        <Button type="submit" busy={busy} className="w-full">
          {t(isNew ? 'Create account' : 'Sign in')}
        </Button>
        <p className="text-center text-sm">
          <button
            type="button"
            className="font-semibold text-saffron-800 underline"
            onClick={() => {
              setIsNew(!isNew);
              setError('');
            }}
          >
            {t(isNew ? 'I already have an account' : 'Create an account')}
          </button>
        </p>
      </form>
    </Page>
  );
}
