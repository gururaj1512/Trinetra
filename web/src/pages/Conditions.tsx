import { CloudRain, Mountain, ShieldAlert, Users, Waves, Wind } from 'lucide-react';
import LineChart from '../components/LineChart';
import Map, { Dot, LEVEL_COLORS, Pin } from '../components/map/Map';
import { Badge, Card, Empty, LevelBadge, Loading, Notice, Page, Table } from '../components/ui';
import type { Conditions as Data, Level, Zone } from '../lib/api';
import { dateTime, day, timeAgo } from '../lib/format';
import { useApi, useEvent } from '../lib/hooks';

const FACTORS = {
  warnings: ['Official warnings', ShieldAlert], weather: ['Weather', CloudRain], air: ['Air quality', Wind],
  river: ['River', Waves], earthquake: ['Earthquake', Mountain], crowd: ['Crowd', Users],
} as const;
const CALM = 'No special steps are needed. Conditions can change, so check again before you travel.';
/** What to do depends on what the danger is, not only on how big it is. */
const ADVICE: Record<string, string> = {
  warnings: 'Follow the official instructions below. They come before anything else on this page.',
  weather: 'Dress for the weather, keep water with you, and wait in a shelter if it gets worse.',
  air: 'Limit hard walking. Children, older people and anyone with breathing problems should wear a well-fitting mask outside.',
  river: 'Stay away from the water edge, keep children close, and follow announcements at the ghats.',
  earthquake: 'Aftershocks are possible. Stay away from damaged buildings and walls.',
  crowd: 'Avoid the busiest zones, keep your group together, and move with the flow, not against it.',
};
const levelOf = (score: number): Level => (score >= 80 ? 'critical' : score >= 55 ? 'high' : score >= 30 ? 'moderate' : 'low');
const age = (seconds: number) => (seconds < 3600 ? 'Current' : `Last reached ${timeAgo(new Date(Date.now() - seconds * 1000).toISOString())}`);

export default function Conditions() {
  const event = useEvent();
  const { data, error } = useApi<Data>('/conditions', 300_000);
  const zones = useApi<Zone[]>('/zones').data ?? [];
  if (!data) return <Page title="Conditions">{error ? <Notice kind="error">{error}</Notice> : <Loading rows={5} />}</Page>;
  const { warnings, weather, air, river, earthquake, crowd } = data.data;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const recent = river?.series.slice(-44) ?? [];
  const known = data.factors.filter((f) => f.score !== null).sort((a, b) => b.score! - a.score!);
  const worst = known[0]?.name;
  return (
    <Page title="Conditions" lead="Official warnings, weather, air, river, earthquakes and crowding around the Sangam. The levels are an early view made by Trinetra. Official instructions come first.">
      {warnings?.items.map((w) => (
        <Notice key={w.identifier} kind={['Extreme', 'Severe'].includes(w.severity) ? 'error' : 'warning'} className="mb-4">
          <p className="flex flex-wrap items-center gap-2 text-base font-semibold">{w.event} <Badge tone="danger">Official, {w.severity.toLowerCase()}</Badge></p>
          <p className="mt-1">{w.headline}</p>{w.headline_hi && <p className="notranslate mt-1" lang="hi">{w.headline_hi}</p>}{w.instruction && <p className="mt-1">{w.instruction}</p>}
          <p className="mt-1 text-xs">Valid until {dateTime(w.expires)} · {w.sender} · SACHET, NDMA</p>
        </Notice>))}
      <Card className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-2xl">Overall risk</h2><LevelBadge level={data.level} />
          <span className="ml-auto text-sm text-muted">Checked {timeAgo(data.checked_at)}</span>
        </div>
        <p className="mt-1">{!data.level ? 'Weather or river data is missing right now, so an overall level would be a guess. The parts that are known are below.' : data.level === 'low' ? CALM : ADVICE[worst] ?? CALM}</p>
        <ul className="mt-4 grid grid-cols-1 gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
          {data.factors.map((factor) => {
            const [name, Icon] = FACTORS[factor.name as keyof typeof FACTORS] ?? [factor.name, ShieldAlert];
            return (
              <li key={factor.name} className="flex gap-3 border-t border-line py-3 text-sm"><Icon size={19} className="mt-0.5 shrink-0 text-brand" aria-hidden />
                <span className="flex-1"><b className="font-semibold">{name}</b><span className="block text-muted">{factor.reason}</span></span>
                <LevelBadge level={factor.score === null ? null : levelOf(factor.score)} /></li>);
          })}
        </ul>
        <p className="mt-2 text-xs text-muted">The overall level equals the worst single factor.</p>
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="grid grid-cols-1 gap-6">
          <Card title="Weather" icon={CloudRain} aside={weather && age(weather.age_seconds)}>
            {weather ? <>
              <p className="font-display text-4xl font-semibold">{Math.round(weather.now.temperature)} °C <span className="font-sans text-base font-normal text-muted">{weather.now.summary}</span></p>
              <p className="mt-1 text-sm text-muted">Feels like {Math.round(weather.now.feels_like)} °C · Humidity {weather.now.humidity}% · Wind {Math.round(weather.now.wind)} km/h, gusts {Math.round(weather.now.gusts)} km/h{weather.now.visibility !== null && ` · Visibility ${weather.now.visibility >= 1000 ? `${Math.round(weather.now.visibility / 1000)} km` : `${Math.round(weather.now.visibility)} m`}`}</p>
              <h3 className="mt-5 mb-2 text-lg">Temperature in the next 24 hours, °C</h3>
              <LineChart label="Temperature per hour in degrees Celsius" unit=" °C" points={weather.hours.map((h) => ({ x: h.time.slice(11, 16), y: h.temperature }))} />
              <h3 className="mt-5 mb-2 text-lg">Rain in the next 24 hours, mm</h3>
              {weather.hours.some((h) => h.rain > 0)
                ? <LineChart bars label="Rain per hour in millimetres" unit=" mm" points={weather.hours.map((h) => ({ x: h.time.slice(11, 16), y: h.rain }))} />
                : <p className="text-sm text-muted">No rain is forecast.</p>}
              <div className="mt-5"><Table head={['Day', 'Sky', 'Low / high', 'Rain']}>{weather.days.map((d) => (
                <tr key={d.date}><td>{day(d.date)}</td><td>{d.summary}</td><td className="tabular-nums">{Math.round(d.low)}° / {Math.round(d.high)}°</td><td className="tabular-nums">{d.rain} mm</td></tr>))}</Table></div>
            </> : <Empty>Weather is not reachable right now.</Empty>}
          </Card>
          <Card title="Zones and assembly points" icon={Users}>
            <Map center={[event.lat, event.lon]} zoom={13} className="h-80">
              {zones.filter((z) => z.kind === 'assembly').map((z) => <Pin key={z.id} at={[z.lat, z.lon]} text="A" color="#1d4ed8">Assembly point: {z.name}</Pin>)}
              {(crowd?.zones ?? []).map((z) => (
                <Dot key={z.id} at={[z.lat, z.lon]} radius={9} color={z.level ? LEVEL_COLORS[z.level] : '#64748b'}
                  label={`${z.name}: ${z.level ? `${z.level}, about ${z.people} people` : 'no reading'}`} />))}
            </Map>
            <p className="mt-2 text-xs text-muted">A marks an assembly point. Grey dots are zones without a reading in the past 30 minutes.</p>
          </Card>
        </div>
        <div className="grid grid-cols-1 gap-6">
          <Card title="Air quality" icon={Wind} aside={air && age(air.age_seconds)}>
            {air ? <>
              <p className="font-display text-4xl font-semibold">{air.aqi} <span className="font-sans text-base font-normal text-muted">US air quality index</span></p>
              <p className="mt-1 mb-4 text-sm text-muted">Fine dust PM2.5 {air.pm2_5} µg/m³ · PM10 {air.pm10} µg/m³</p>
              {air.hours.length > 1 && <LineChart label="Air quality index per hour" points={air.hours.map((h) => ({ x: h.time.slice(11, 16), y: h.aqi }))} />}
              <p className="mt-3 text-xs text-muted">US index, where above 150 is unhealthy. The risk level stays lower than for a storm, because bad air harms over hours: rest often, and wear a mask if you are sensitive. India's own index uses other limits. This is a regional model, not a street sensor.</p>
            </> : <Empty>Air quality is not reachable right now.</Empty>}
          </Card>
          <Card title="River flow near the Sangam" icon={Waves} aside={river && age(river.age_seconds)}>
            {river ? <>
              <p className="font-display text-4xl font-semibold">{Math.round(river.today).toLocaleString('en-IN')} m³/s <span className="font-sans text-base font-normal text-muted">today</span></p>
              <p className="mt-1 mb-4 text-sm text-muted">Highest in the next two weeks: {Math.round(river.peak.discharge).toLocaleString('en-IN')} m³/s on {day(river.peak.date)}.</p>
              <LineChart label="Daily river flow in cubic metres per second" unit=" m³/s"
                forecastFrom={Math.max(0, recent.findIndex((p) => p.date >= today))}
                points={recent.map((p) => ({ x: new Date(`${p.date}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), y: p.discharge }))}
                reference={{ value: Math.round(river.usual), label: 'Usual' }} />
              <p className="mt-3 text-xs text-muted">The usual line is the lower of the 60-day and 14-day medians. This is a global model on a grid of about 5 km, not a water-level gauge.</p>
            </> : <Empty>The river model is not reachable right now.</Empty>}
          </Card>
          <Card title="Earthquakes, past 30 days" icon={Mountain} aside={earthquake && age(earthquake.age_seconds)}>
            {!earthquake ? <Empty>USGS is not reachable right now.</Empty>
              : earthquake.events.length === 0 ? <Empty>None of magnitude 3 or more within {earthquake.radius_km} km.</Empty>
              : <ul className="max-h-80 divide-y divide-line overflow-auto text-sm">{earthquake.events.slice(0, 12).map((e) => (
                  <li key={e.time} className="flex gap-3 py-2.5"><b className="w-10 font-display text-lg leading-tight tabular-nums">{e.magnitude.toFixed(1)}</b>
                    <span className="flex-1">{e.place}<span className="block text-muted">{dateTime(e.time)} · {e.distance_km} km away</span></span></li>))}</ul>}
            <p className="mt-3 text-xs text-muted">Earthquakes cannot be predicted. This lists ones that already happened.</p>
          </Card>
        </div>
      </div>
      <p className="mt-6 text-xs text-muted">Sources: SACHET by NDMA, Open-Meteo, Copernicus (CAMS and GloFAS), USGS, OpenStreetMap.</p>
    </Page>);
}
