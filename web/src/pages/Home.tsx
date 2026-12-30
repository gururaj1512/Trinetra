import { Ambulance, CloudLightning, MapPinned, ScanFace, Users, Video, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClass, LevelBadge } from '../components/ui.tsx';
import { useData } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { timeAgo } from '../lib/format.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Outlook, Role, Zone } from '../lib/types.ts';

const TASKS: { to: string; icon: LucideIcon; title: string; text: string; roles?: Role[] }[] = [
  { to: '/lost-found', icon: ScanFace, title: 'Lost and found', text: 'Report a missing or found person and get told when staff find a match.' },
  { to: '/family', icon: Users, title: 'Family', text: 'Share your location with your group and get an alert when someone drifts away.', roles: ['pilgrim'] },
  { to: '/map', icon: MapPinned, title: 'Map', text: 'Walk around closures and dense crowds. Save the map for use without a connection.' },
  { to: '/hazards', icon: CloudLightning, title: 'Hazards', text: 'Weather, river and earthquake data for the event area.' },
  { to: '/monitoring', icon: Video, title: 'Monitoring', text: 'Count people, find faces and check for weapons in photos, videos and cameras.', roles: ['admin'] },
  { to: '/medical', icon: Ambulance, title: 'Medical', text: 'Take requests, send ambulances and follow them.', roles: ['medical', 'admin'] },
];

export function Home() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { data: zones } = useData<Zone[]>('/zones', 'zone');
  const { data: outlook } = useData<Outlook>('/hazards');
  const measured = zones?.filter((z) => z.level) ?? [];
  const role = user?.role ?? 'pilgrim';

  return (
    <main>
      <title>Trinetra</title>
      <section className="border-b border-saffron-100 bg-linear-to-b from-saffron-100 to-paper">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1fr_auto] md:py-16">
          <div>
            <h1 className="max-w-xl text-3xl leading-tight font-bold sm:text-5xl">{t('Stay safe and stay together')}</h1>
            <p className="mt-4 max-w-xl text-lg text-stone-700">
              {t('Help for pilgrims at large gatherings: emergency help, lost people, family tracking and a guided map.')}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/sos" className={`${buttonClass('danger')} min-h-14 px-8 text-lg`}>
                {t('SOS: get help now')}
              </Link>
              <Link to="/lost-found/report" className={`${buttonClass('plain')} min-h-14 px-6 text-base`}>
                {t('Report a lost person')}
              </Link>
            </div>
            <p className="mt-4 text-sm text-stone-700">
              {t('In India you can also call 112 for any emergency.')}{' '}
              <a href="tel:112" className="font-semibold text-saffron-800 underline">
                {t('Call 112')}
              </a>
            </p>
          </div>
          <img src="/logo-512.webp" alt="" width={280} height={280} className="mx-auto hidden md:block" />
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <section aria-labelledby="now" className="mb-10">
          <h2 id="now" className="mb-3 text-xl">
            {t('Right now')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link to="/hazards" className="card hover:border-saffron-500">
              <p className="text-sm text-stone-600">{t('Hazard level')}</p>
              <p className="my-1">
                {outlook?.level ? <LevelBadge level={outlook.level} /> : t(outlook ? 'No data right now' : 'Loading')}
              </p>
              {outlook?.current && <p className="text-sm">{Math.round(outlook.current.temperature_2m)} °C</p>}
            </Link>
            {measured.slice(0, 7).map((zone) => (
              <Link key={zone.id} to="/map" className="card hover:border-saffron-500">
                <p className="text-sm text-stone-600">{zone.name}</p>
                <p className="my-1">
                  <LevelBadge level={zone.level} />
                </p>
                <p className="text-sm text-stone-600">{zone.measured_at && timeAgo(zone.measured_at)}</p>
              </Link>
            ))}
            {zones && measured.length === 0 && (
              <p className="card text-sm text-stone-600">{t('No crowd levels have been measured yet.')}</p>
            )}
          </div>
        </section>
        <section aria-labelledby="tasks">
          <h2 id="tasks" className="mb-3 text-xl">
            {t('What do you need?')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TASKS.filter((task) => !task.roles || task.roles.includes(role)).map(({ to, icon: Icon, title, text }) => (
              <Link key={to} to={to} className="card flex gap-4 hover:border-saffron-500">
                <Icon className="size-7 shrink-0 text-saffron-700" aria-hidden />
                <span>
                  <span className="block font-display font-semibold text-stone-900">{t(title)}</span>
                  <span className="text-sm text-stone-600">{t(text)}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
