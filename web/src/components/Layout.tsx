import { Bell, Languages, LogOut, Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { api, useData } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { timeAgo } from '../lib/format.ts';
import { LANGUAGES, openMoreLanguages, useI18n, type Language } from '../lib/i18n.tsx';
import { onTopic } from '../lib/live.ts';
import type { Alert, Role } from '../lib/types.ts';
import { Assistant } from './Assistant.tsx';
import { Badge, buttonClass, Empty } from './ui.tsx';

const LINKS: { to: string; label: string; roles?: Role[] }[] = [
  { to: '/map', label: 'Map' },
  { to: '/lost-found', label: 'Lost and found' },
  { to: '/family', label: 'Family', roles: ['pilgrim'] },
  { to: '/hazards', label: 'Hazards' },
  { to: '/sos', label: 'SOS', roles: ['pilgrim'] },
  { to: '/monitoring', label: 'Monitoring', roles: ['admin'] },
  { to: '/medical', label: 'Medical', roles: ['medical', 'admin'] },
  { to: '/admin', label: 'Admin', roles: ['admin'] },
];

export function Layout() {
  const { t, language, setLanguage } = useI18n();
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const links = LINKS.filter((l) => !l.roles || l.roles.includes(user?.role ?? 'pilgrim'));

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#content" className="sr-only focus:not-sr-only focus:p-3">
        {t('Skip to content')}
      </a>
      <header className="sticky top-0 z-30 border-b border-saffron-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link to="/" className="mr-auto flex items-center gap-2 lg:mr-4" onClick={() => setOpen(false)}>
            <img src="/logo.webp" alt="" width={40} height={40} />
            <span className="font-display text-lg font-bold text-saffron-800">Trinetra</span>
          </Link>
          <nav aria-label={t('Main')} className="mr-auto hidden gap-1 lg:flex">
            {links.map((link) => (
              <NavLink key={link.to} to={link.to} className={navLook}>
                {t(link.label)}
              </NavLink>
            ))}
          </nav>
          <label className="flex items-center gap-1 text-sm">
            <Languages className="size-4 text-stone-600" aria-hidden />
            <span className="sr-only">{t('Language')}</span>
            <select
              className="notranslate max-w-24 rounded-md bg-transparent py-2"
              value={language}
              onChange={(e) => (e.target.value === 'more' ? openMoreLanguages() : setLanguage(e.target.value as Language))}
            >
              {Object.entries(LANGUAGES).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
              <option value="more">More…</option>
            </select>
          </label>
          {user ? (
            <Alerts />
          ) : (
            <Link to="/login" className={buttonClass()}>
              {t('Sign in')}
            </Link>
          )}
          {user && (
            <button type="button" onClick={signOut} title={t('Sign out')} aria-label={t('Sign out')} className="hidden p-2 lg:block">
              <LogOut className="size-5" aria-hidden />
            </button>
          )}
          <button
            type="button"
            className="p-2 lg:hidden"
            aria-expanded={open}
            aria-label={t(open ? 'Close menu' : 'Open menu')}
            onClick={() => setOpen(!open)}
          >
            {open ? <X className="size-6" aria-hidden /> : <Menu className="size-6" aria-hidden />}
          </button>
        </div>
        {open && (
          <nav aria-label={t('Main')} className="grid gap-1 border-t border-saffron-100 p-3 lg:hidden">
            {links.map((link) => (
              <NavLink key={link.to} to={link.to} className={navLook} onClick={() => setOpen(false)}>
                {t(link.label)}
              </NavLink>
            ))}
            {user && (
              <button type="button" onClick={signOut} className="flex items-center gap-2 rounded-lg px-3 py-3 text-left text-sm font-medium">
                <LogOut className="size-4" aria-hidden /> {t('Sign out')}
              </button>
            )}
          </nav>
        )}
      </header>
      <div id="google_translate" className="mx-auto w-full max-w-6xl px-4 empty:hidden sm:px-6" />
      <div id="content" className="flex-1 pb-24" key={pathname.split('/')[1]}>
        <Outlet />
      </div>
      {user && <Assistant />}
    </div>
  );
}

const navLook = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-3 text-sm font-medium lg:py-2 ${
    isActive ? 'bg-saffron-100 text-saffron-900' : 'text-stone-700 hover:bg-saffron-50 hover:text-saffron-800'
  }`;

function Alerts() {
  const { t } = useI18n();
  const { data, reload } = useData<Alert[]>('/alerts', 'alert');
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<Alert | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const fresh = data?.filter((a) => !a.acknowledged) ?? [];

  useEffect(() => onTopic('alert', (message) => message.alert && setToast(message.alert as Alert)), []);
  useEffect(() => {
    if (!toast || toast.severity === 'critical' || toast.kind === 'lost_found') return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const done = async (alert: Alert) => {
    await api(`/alerts/${alert.id}/acknowledge`, { method: 'POST' }).catch(() => {});
    reload();
  };

  return (
    <div className="relative" ref={box}>
      <button type="button" className="relative p-2" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bell className="size-5" aria-hidden />
        <span className="sr-only">{t('Alerts')}</span>
        {fresh.length > 0 && (
          <span className="absolute top-0 right-0 min-w-5 rounded-full bg-red-700 px-1 text-center text-xs font-bold text-white">
            {fresh.length > 9 ? '9+' : fresh.length}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-16 z-40 max-h-[70dvh] overflow-auto rounded-2xl border border-saffron-100 bg-white p-3 shadow-xl sm:absolute sm:inset-x-auto sm:top-12 sm:right-0 sm:w-96">
          <h2 className="mb-2 text-base">{t('Alerts')}</h2>
          {data?.length ? (
            <ul className="space-y-2">
              {data.map((alert) => (
                <li key={alert.id} className={`rounded-xl border border-stone-200 p-3 text-sm ${alert.acknowledged ? 'opacity-60' : ''}`}>
                  <AlertText alert={alert} onOpen={() => setOpen(false)} />
                  {!alert.acknowledged && (
                    <button type="button" className="mt-1 font-semibold text-saffron-800" onClick={() => done(alert)}>
                      {t('Mark as handled')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{t('No alerts.')}</Empty>
          )}
        </div>
      )}
      {toast && !open && (
        <div role="alert" className="fixed inset-x-3 top-20 z-40 rounded-xl border-2 border-saffron-600 bg-white p-4 text-sm shadow-xl sm:inset-x-auto sm:right-6 sm:w-96">
          <button type="button" className="float-right p-1" aria-label={t('Close')} onClick={() => setToast(null)}>
            <X className="size-4" aria-hidden />
          </button>
          <AlertText alert={toast} onOpen={() => setToast(null)} />
        </div>
      )}
    </div>
  );
}

const SEVERITY = { info: 'info', warning: 'warning', critical: 'critical' } as const;

function AlertText({ alert, onOpen }: { alert: Alert; onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <div className="notranslate">
      <div className="flex items-center gap-2 text-stone-600">
        <Badge tone={SEVERITY[alert.severity]}>{t(alert.severity)}</Badge> {timeAgo(alert.created_at)}
      </div>
      <p className="mt-1 font-semibold text-stone-900">{alert.title}</p>
      {alert.body && <p className="text-stone-700">{alert.body}</p>}
      {alert.link && (
        <Link to={alert.link} onClick={onOpen} className="font-semibold text-saffron-800 underline">
          {t('Open')}
        </Link>
      )}
    </div>
  );
}
