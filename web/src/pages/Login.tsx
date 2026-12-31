import { LogIn, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import Confluence from '../components/Confluence';
import { Button, Field, Input, Notice } from '../components/ui';
import { useAction, useEvent } from '../lib/hooks';
import { ROLE_HOME } from '../lib/labels';
import { useSession } from '../lib/session';

export default function Login() {
  const { user, signIn, register } = useSession();
  const { registration } = useEvent();
  const [params, setParams] = useSearchParams();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const { busy, error, setError, run } = useAction();
  const [show, setShow] = useState(false);
  const isNew = params.has('new') && registration;
  if (user) return <Navigate to={user.must_change_password ? '/account?tab=security' : from ?? ROLE_HOME[user.role]} replace />;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget), text = (key: string) => String(form.get(key) ?? '');
    void run(() => (isNew ? register({ name: text('name'), email: text('email'), password: text('password'), phone: text('phone') || null })
      : signIn(text('email'), text('password'))));
  };
  return (
    <main id="main" className="mx-auto grid grid-cols-1 max-w-5xl gap-0 px-4 pt-8 pb-32 sm:px-6 md:grid-cols-[1fr_1.1fr] md:pt-14">
      <title>{isNew ? 'Create an account · Trinetra' : 'Sign in · Trinetra'}</title>
      <div className="relative overflow-hidden rounded-t-2xl bg-[#0b3f52] p-7 text-white md:rounded-l-2xl md:rounded-tr-none">
        <Confluence className="absolute right-[-30%] bottom-[-18%] w-[130%] opacity-60 max-md:hidden" />
        <h2 className="relative text-3xl leading-tight">{isNew ? 'Your reports, on any phone' : 'Welcome back'}</h2>
        <p className="relative mt-2 max-w-xs text-sm text-[#d8ecf2]">Pilgrims, volunteers, medical teams and the control room share one sign-in. You land on the page for your role.</p>
      </div>
      <div className="rounded-b-2xl border border-line bg-surface p-6 shadow-card sm:p-8 md:rounded-r-2xl md:rounded-bl-none">
        <h1 className="text-3xl">{isNew ? 'Create an account' : 'Sign in'}</h1>
        <p className="mt-1 mb-5 text-sm text-muted">You can send an SOS or report a missing person without an account.</p>
        <form onSubmit={submit} className="space-y-4">
          {isNew && <Field label="Your name"><Input name="name" required maxLength={120} autoComplete="name" /></Field>}
          <Field label="Email" hint={isNew ? 'Used to sign in. Trinetra does not send emails.' : undefined}><Input name="email" type="email" required maxLength={200} autoComplete="email" /></Field>
          {isNew && <Field label="Phone (optional)"><Input name="phone" type="tel" maxLength={25} pattern="[0-9+\(\)\-\s]+" autoComplete="tel" /></Field>}
          <Field label="Password" hint={isNew ? 'At least 8 characters.' : undefined}><Input name="password" type={show ? 'text' : 'password'} required minLength={isNew ? 8 : 1} maxLength={200} autoComplete={isNew ? 'new-password' : 'current-password'} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password</label>
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" size="lg" className="w-full" busy={busy}>{isNew ? <><UserPlus size={18} aria-hidden /> Create account</> : <><LogIn size={18} aria-hidden /> Sign in</>}</Button>
        </form>
        {registration && <p className="mt-5 text-sm">{isNew ? 'Already registered?' : 'New here?'}{' '}
          <button type="button" className="link" onClick={() => { setError(null); setParams(isNew ? {} : { new: '1' }, { replace: true, state: { from } }); }}>{isNew ? 'Sign in' : 'Create an account'}</button></p>}
        {!isNew && <p className="mt-2 text-sm text-muted">Forgot the password? An administrator can give you a temporary one. <Link to="/" className="link">Back to the home page</Link></p>}
      </div>
    </main>);
}
