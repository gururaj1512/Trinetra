import { CloudSun, HeartHandshake, Landmark, MapPinned, ScanFace, Siren } from 'lucide-react';
import { Link } from 'react-router-dom';
import om from '../assets/om.webp';
import { LevelBadge } from '../components/ui';
import type { Conditions } from '../lib/api';
import { useApi, useEvent } from '../lib/hooks';

const FEATURES = [
  ['/lost-found', ScanFace, 'Lost & Found', 'Report someone missing or found. Photos are compared with other reports and camera footage.'],
  ['/family', HeartHandshake, 'Family tracking', 'Share your location inside a private group and see when someone is too far away.'],
  ['/map', MapPinned, 'Map and routes', 'Find hospitals, water, toilets and police, and walk the less crowded way.'],
  ['/sacred-sites', Landmark, 'Sacred sites', 'Temples and ghats around the Sangam, with directions.'],
  ['/disaster', CloudSun, 'Conditions', 'Weather, river flow, earthquakes and crowding, with a warning level.'],
  ['/sos', Siren, 'SOS and ambulance', 'Send your location to the medical team and follow the ambulance status.'],
] as const;

export default function Home() {
  const event = useEvent();
  const { data, error } = useApi<Conditions>('/conditions', 300_000);
  const weather = data?.data.weather;
  return (
    <main id="main" className="pb-28">
      <title>Trinetra · Safety and guidance for pilgrims</title>
      <section className="bg-sacred text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1fr_auto] md:py-16">
          <div>
            <p className="font-medium text-saffron-100">{event.name}</p>
            <h1 className="mt-2 max-w-2xl text-3xl leading-tight font-semibold text-white sm:text-5xl">Stay safe, stay together</h1>
            <p className="mt-4 max-w-xl text-lg text-saffron-50">Find a lost person, keep your family in sight, plan a calmer route and get help quickly.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/lost-found" className="btn bg-white text-saffron-800 hover:bg-saffron-50">Report a lost person</Link>
              <Link to="/map" className="btn border border-white/70 text-white hover:bg-white/10">Open the map</Link>
            </div>
          </div>
          <img src={om} alt="" width={200} height={200} className="hidden md:block" />
        </div>
      </section>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Link to="/disaster" className="-mt-6 flex flex-wrap items-center gap-x-8 gap-y-2 rounded-xl border border-saffron-100 bg-white p-5 shadow-sacred hover:border-saffron-300">
          <span className="font-semibold">Right now</span>
          {data ? <>
            <span className="flex items-center gap-2 text-sm">Risk <LevelBadge level={data.level} /></span>
            {weather && <span className="text-sm">{weather.now.summary}, {Math.round(weather.now.temperature)} °C</span>}
            <span className="text-sm">{data.data.crowd?.worst ? <>Busiest zone <LevelBadge level={data.data.crowd.worst} /></> : 'No live crowd readings'}</span>
          </> : <span className="text-sm text-stone-600">{error ?? 'Checking conditions…'}</span>}
        </Link>
        <h2 className="mt-12 mb-5 text-2xl font-semibold">What you can do here</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([to, Icon, title, text]) => (
            <Link key={to} to={to} className="rounded-xl border border-saffron-100 bg-white p-5 shadow-sacred hover:border-saffron-400">
              <Icon size={26} className="text-saffron-700" aria-hidden />
              <h3 className="mt-3 text-lg font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-stone-600">{text}</p>
            </Link>))}
        </div>
        <p className="mt-10 text-sm text-stone-600">
          In danger, call <a className="font-semibold text-saffron-800 underline" href="tel:112">112</a>. Ambulance{' '}
          <a className="font-semibold text-saffron-800 underline" href="tel:108">108</a>. Lost children{' '}
          <a className="font-semibold text-saffron-800 underline" href="tel:1098">1098</a>.
        </p>
      </div>
    </main>
  );
}
