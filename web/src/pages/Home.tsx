import { ArrowRight, BellRing, CloudSun, HeartHandshake, MapPinned, Megaphone, PhoneCall, ScanFace, ShieldAlert, Siren } from 'lucide-react';
import { Link } from 'react-router-dom';
import Confluence from '../components/Confluence';
import { Badge, Button, Card, Empty, LevelBadge, Loading } from '../components/ui';
import type { Announcement, Conditions, MySpace } from '../lib/api';
import { timeAgo } from '../lib/format';
import { useApi, useEvent } from '../lib/hooks';
import { CASE_STATUS, incidentName, INCIDENT_STATUS, SOS_STATUS, sosName } from '../lib/labels';
import { PUBLIC_ITEMS } from '../lib/navigation';
import { useSession } from '../lib/session';

const NEEDS = [
  ['/sos', Siren, 'I need help now', 'Medical team, ambulance, fire or police', 'bg-danger text-white dark:text-[#2a0507]'],
  ['/lost-found', ScanFace, 'Someone is lost', 'Report with a photo and start the search', 'bg-brand text-on-brand'],
  ['/map', MapPinned, 'Find my way', 'Water, toilets, hospitals and calm routes', 'bg-accent text-[#2b1a00]'],
  ['/family', HeartHandshake, 'Stay together', 'See your family on one private map', 'bg-[#17303d] text-white dark:bg-[#24414f]'],
] as const;
const NUMBERS = [['112', 'All emergencies'], ['108', 'Ambulance'], ['100', 'Police'], ['101', 'Fire'], ['1098', 'Lost children']];

export default function Home() {
  const event = useEvent();
  const { user } = useSession();
  const { data, error } = useApi<Conditions>('/conditions', 300_000);
  const news = useApi<Announcement[]>('/announcements', 60_000).data;
  const weather = data?.data.weather?.now;
  const official = data?.data.warnings?.items[0];
  return (
    <main id="main" className="pb-32">
      <title>Trinetra · Safety and guidance for pilgrims</title>
      <section className="overflow-hidden bg-[#0b3f52] text-white">
        <div className="relative mx-auto max-w-7xl px-4 pt-10 pb-28 sm:px-6 md:pt-16 lg:px-8">
          <Confluence className="absolute -top-6 right-0 h-[118%] max-md:opacity-25 md:right-2" />
          <div className="relative max-w-xl">
            <p className="font-medium text-[#ffd48a]">{event.name}</p>
            <h1 className="mt-1 text-5xl leading-[1.02] sm:text-6xl">Arrive safely.<br />Leave together.</h1>
            <p className="mt-4 max-w-md text-lg text-[#d8ecf2]">One place to get help, find a lost person, keep your family in sight and choose a calmer route.</p>
          </div>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <nav aria-label="What do you need?" className="relative -mt-20 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {NEEDS.map(([to, Icon, title, text, color]) => (
            <Link key={to} to={to} className={`group flex min-h-36 flex-col rounded-2xl p-4 shadow-card transition-transform hover:-translate-y-0.5 sm:p-5 ${color}`}>
              <Icon size={28} aria-hidden />
              <span className="mt-auto flex items-center justify-between gap-2 pt-4 font-display text-xl leading-tight font-semibold sm:text-2xl">{title}<ArrowRight size={18} className="shrink-0 max-sm:hidden" aria-hidden /></span>
              <span className="mt-1 min-h-10 text-sm opacity-90">{text}</span>
            </Link>))}
        </nav>

        <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-6">
            {user && <Mine name={user.name.split(' ')[0]} />}
            <Card title="Right now" icon={CloudSun} aside={<Link to="/conditions" className="link">All conditions</Link>}>
              {!data ? (error ? <Empty>{error}</Empty> : <Loading rows={1} />) : <>
                {official && <div className="mb-4 flex items-start gap-3 rounded-xl bg-warn-soft p-3.5 text-sm text-warn-ink"><ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden /><span><b>Official warning: {official.event}.</b> {official.headline}</span></div>}
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                  {([['Overall risk', <LevelBadge level={data.level} />],
                    ['Weather', weather ? `${Math.round(weather.temperature)} °C, ${weather.summary.toLowerCase()}` : 'Not reachable'],
                    ['Air quality', data.data.air ? `Index ${data.data.air.aqi}` : 'Not reachable'],
                    ['Busiest zone', <LevelBadge level={data.data.crowd?.worst ?? null} />]] as const).map(([name, value]) => (
                    <div key={name}><dt className="text-sm text-muted">{name}</dt><dd className="mt-1 font-semibold">{value}</dd></div>))}
                </dl></>}
            </Card>
            <section>
              <h2 className="mb-3 text-2xl">Everything on Trinetra</h2>
              <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                {PUBLIC_ITEMS.filter(({ to }) => to !== '/sos').map(({ to, text, about, icon: Icon }) => (
                  <li key={to} className="border-t border-line"><Link to={to} className="flex gap-3.5 rounded-lg py-3.5 hover:bg-sunken">
                    <Icon size={21} className="mt-0.5 shrink-0 text-brand" aria-hidden /><span><b className="font-semibold">{text}</b><span className="block text-sm text-muted">{about}</span></span></Link></li>))}
              </ul>
            </section>
          </div>
          <div className="space-y-6">
            <Card title="Announcements" icon={Megaphone}>
              {!news?.length ? <p className="text-sm text-muted">Nothing new from the control room.</p>
                : <ul className="space-y-4">{news.slice(0, 5).map((item) => (
                    <li key={item.id} className="text-sm"><div className="flex flex-wrap items-center gap-2"><b>{item.title}</b>{item.severity !== 'info' && <Badge tone={item.severity === 'critical' ? 'danger' : 'warn'}>{item.severity === 'critical' ? 'Urgent' : 'Important'}</Badge>}</div>
                      {item.body && <p>{item.body}</p>}<p className="text-xs text-muted">{timeAgo(item.created_at)}</p></li>))}</ul>}
            </Card>
            <Card title="Call for help" icon={PhoneCall}>
              <ul className="divide-y divide-line">{NUMBERS.map(([number, name]) => (
                <li key={number}><a href={`tel:${number}`} className="flex items-center justify-between py-2.5 hover:text-brand"><span className="text-sm">{name}</span><b className="font-display text-xl">{number}</b></a></li>))}</ul>
            </Card>
            {!user && <Card title="Keep it all in one place" icon={BellRing}>
              <p className="text-sm text-muted">With a free account your reports, requests and family group follow you to any phone, and you get a notice when something changes. Nothing here needs one.</p>
              <Button asChild variant="soft" className="mt-4 w-full"><Link to="/login?new=1">Create an account</Link></Button>
            </Card>}
          </div>
        </div>
      </div>
    </main>);
}

function Mine({ name }: { name: string }) {
  const { data } = useApi<MySpace>('/me', 30_000);
  if (!data) return null;
  const open = [
    ...data.sos.filter((s) => !['completed', 'cancelled'].includes(s.status)).map((s) => [s.reference, '/sos', sosName(s.need), SOS_STATUS[s.status]] as const),
    ...data.cases.filter((c) => c.status === 'open').map((c) => [c.reference, '/account', c.name ?? 'Person report', CASE_STATUS.open] as const),
    ...data.incidents.filter((i) => !['resolved', 'dismissed'].includes(i.status)).map((i) => [i.reference, '/account', incidentName(i.kind), INCIDENT_STATUS[i.status]] as const),
  ];
  return (
    <Card title={<>Namaste, <span className="notranslate">{name}</span></>} aside={<Link to="/account" className="link">My space</Link>}>
      {open.length === 0 ? <p className="text-sm text-muted">You have no open reports or requests.</p>
        : <ul className="divide-y divide-line">{open.map(([reference, to, text, [status, tone]]) => (
            <li key={reference}><Link to={to} className="flex items-center gap-3 py-2.5 text-sm"><b className="notranslate font-semibold">{text}</b><span className="text-muted">{reference}</span><span className="ml-auto"><Badge tone={tone}>{status}</Badge></span></Link></li>))}</ul>}
    </Card>);
}
