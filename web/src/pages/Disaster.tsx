import { CloudRain, Mountain, Users, Waves } from 'lucide-react';
import LineChart from '../components/LineChart';
import Map, { Dot, LEVEL_COLORS, Pin } from '../components/Map';
import { Card, Empty, LevelBadge, Loading, Notice, Page } from '../components/ui';
import type { Conditions, Level, Zone } from '../lib/api';
import { dateTime, day, timeAgo } from '../lib/format';
import { useApi, useEvent } from '../lib/hooks';

const NAMES = {
  weather: ['Weather', CloudRain], river: ['River', Waves], earthquake: ['Earthquake', Mountain], crowd: ['Crowd', Users],
} as const;
const ADVICE: Record<Level, string> = {
  low: 'No special steps are needed. Conditions can change, so check again before you travel.',
  moderate: 'Take care near the river and keep your group together.',
  high: 'Avoid the ghats and dense areas if you can, and follow announcements.',
  critical: 'Follow official instructions now. Move calmly to an assembly point if you are told to.',
};
const levelOf = (score: number): Level => (score >= 80 ? 'critical' : score >= 55 ? 'high' : score >= 30 ? 'moderate' : 'low');
const age = (seconds: number) => (seconds < 3600 ? 'Current' : `Last reached ${timeAgo(new Date(Date.now() - seconds * 1000).toISOString())}`);

export default function Disaster() {
  const event = useEvent();
  const { data, error } = useApi<Conditions>('/conditions', 300_000);
  const zones = useApi<Zone[]>('/zones').data ?? [];
  if (!data) return <Page title="Conditions">{error ? <Notice kind="error">{error}</Notice> : <Loading />}</Page>;
  const { weather, river, earthquake, crowd } = data.data;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const recent = river?.series.slice(-44) ?? [];
  return (
    <Page title="Conditions" lead="An early view of weather, river, earthquake and crowd risk. It is not an official warning. For those, follow IMD, CWC and NDMA.">
      <Card className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">Overall risk</h2><LevelBadge level={data.level} />
          <span className="ml-auto text-sm text-stone-600">Checked {timeAgo(data.checked_at)}</span>
        </div>
        <p className="mt-2 text-stone-700">{data.level ? ADVICE[data.level]
          : 'Weather or river data is missing right now, so an overall level would be a guess. The parts that are known are below.'}</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {data.factors.map((factor) => {
            const [name, Icon] = NAMES[factor.name as keyof typeof NAMES];
            return (
              <li key={factor.name} className="rounded-lg bg-stone-50 p-3 text-sm">
                <span className="mb-1 flex items-center gap-2 font-semibold"><Icon size={16} aria-hidden /> {name}
                  <span className="ml-auto"><LevelBadge level={factor.score === null ? null : levelOf(factor.score)} /></span></span>
                {factor.reason}
              </li>);
          })}
        </ul>
        <p className="mt-3 text-xs text-stone-600">The overall level equals the worst single factor.</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Weather" aside={weather && age(weather.age_seconds)}>
          {weather ? <>
            <p className="text-3xl font-semibold">{Math.round(weather.now.temperature)} °C <span className="text-base font-normal text-stone-600">{weather.now.summary}</span></p>
            <p className="mt-1 text-sm text-stone-600">Feels like {Math.round(weather.now.feels_like)} °C · Humidity {weather.now.humidity}% · Wind {Math.round(weather.now.wind)} km/h, gusts {Math.round(weather.now.gusts)} km/h</p>
            <h3 className="mt-5 mb-2 text-sm font-semibold">Rain in the next 24 hours, mm</h3>
            {weather.hours.some((h) => h.rain > 0)
              ? <LineChart bars label="Rain per hour in millimetres" unit=" mm" points={weather.hours.map((h) => ({ x: h.time.slice(11, 16), y: h.rain }))} />
              : <Empty>No rain is forecast.</Empty>}
            <div className="overflow-x-auto"><table className="mt-4 w-full text-left text-sm">
              <thead className="text-stone-600"><tr><th className="py-1 font-medium">Day</th><th className="font-medium">Sky</th><th className="text-right font-medium">Low / high</th><th className="text-right font-medium">Rain</th></tr></thead>
              <tbody>{weather.days.map((d) => (
                <tr key={d.date} className="border-t border-stone-100"><td className="py-1.5">{day(d.date)}</td><td>{d.summary}</td>
                  <td className="text-right tabular-nums">{Math.round(d.low)}° / {Math.round(d.high)}°</td><td className="text-right tabular-nums">{d.rain} mm</td></tr>))}</tbody>
            </table></div>
          </> : <Empty>Weather is not reachable right now.</Empty>}
        </Card>

        <Card title="River flow near the Sangam" aside={river && age(river.age_seconds)}>
          {river ? <>
            <p className="text-3xl font-semibold">{Math.round(river.today).toLocaleString('en-IN')} m³/s <span className="text-base font-normal text-stone-600">today</span></p>
            <p className="mt-1 mb-4 text-sm text-stone-600">Highest in the next two weeks: {Math.round(river.peak.discharge).toLocaleString('en-IN')} m³/s on {day(river.peak.date)}.</p>
            <LineChart label="Daily river flow in cubic metres per second" unit=" m³/s"
              forecastFrom={Math.max(0, recent.findIndex((p) => p.date >= today))}
              points={recent.map((p) => ({ x: new Date(`${p.date}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), y: p.discharge }))}
              reference={{ value: river.usual, label: 'Usual' }} />
            <p className="mt-3 text-xs text-stone-600">The usual line is the lower of the 60-day and 14-day medians. This is a global model on a grid of about 5 km, not a water-level gauge.</p>
          </> : <Empty>The river model is not reachable right now.</Empty>}
        </Card>

        <Card title="Zones and assembly points">
          <Map center={[event.lat, event.lon]} zoom={13} className="h-80">
            {zones.filter((z) => z.kind === 'assembly').map((z) => <Pin key={z.id} at={[z.lat, z.lon]} text="A" color="#1d4ed8">Assembly point: {z.name}</Pin>)}
            {(crowd?.zones ?? []).map((z) => (
              <Dot key={z.id} at={[z.lat, z.lon]} radius={9} color={z.level ? LEVEL_COLORS[z.level] : '#78716c'}
                label={`${z.name}: ${z.level ? `${z.level}, about ${z.people} people` : 'no reading'}`} />))}
          </Map>
          <p className="mt-2 text-xs text-stone-600">A marks an assembly point. Grey dots are zones without a reading in the past 30 minutes.</p>
        </Card>

        <Card title="Earthquakes, past 30 days" aside={earthquake && age(earthquake.age_seconds)}>
          {!earthquake ? <Empty>USGS is not reachable right now.</Empty>
            : earthquake.events.length === 0 ? <Empty>None of magnitude 3 or more within {earthquake.radius_km} km.</Empty>
            : <ul className="max-h-80 divide-y divide-stone-100 overflow-auto text-sm">{earthquake.events.slice(0, 12).map((e) => (
                <li key={e.time} className="flex gap-3 py-2"><b className="w-10 tabular-nums">{e.magnitude.toFixed(1)}</b>
                  <span className="flex-1">{e.place}<span className="block text-stone-600">{dateTime(e.time)} · {e.distance_km} km away</span></span></li>))}</ul>}
          <p className="mt-3 text-xs text-stone-600">Earthquakes cannot be predicted. This lists ones that already happened.</p>
        </Card>
      </div>
      <p className="mt-6 text-xs text-stone-600">Sources: Open-Meteo, GloFAS, USGS, OpenStreetMap.</p>
    </Page>
  );
}
