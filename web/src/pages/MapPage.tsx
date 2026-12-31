import { AlertTriangle, ArrowUpDown, Download, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Polyline } from 'react-leaflet';
import Map, { Dot, LEVEL_COLORS, Pin, type Point } from '../components/Map';
import { PlaceSearch, type Picked } from '../components/PlacePicker';
import { Card, Empty, Field, Notice, Page } from '../components/ui';
import { api, type Camp, type Level, type Place, type ZoneCrowd } from '../lib/api';
import { dateTime, distance } from '../lib/format';
import { useAction, useApi, useEvent, useStored } from '../lib/hooks';
import { savedMapDate, saveForOffline } from '../lib/offline';
import { canSpeak, speak } from '../lib/speech';

const LAYERS: [string, string][] = [
  ['hospital', 'Hospitals'], ['pharmacy', 'Pharmacies'], ['police', 'Police'], ['toilets', 'Toilets'],
  ['water', 'Drinking water'], ['worship', 'Temples'], ['ghat', 'Ghats'], ['station', 'Stations'],
];
interface Route {
  distance_m: number; minutes: number; gap_m: number; path: Point[]; crowded: { name: string; level: Level }[];
  steps: { text: string; distance_m: number }[];
}
interface SavedTrip { from: Picked; to: Picked; mode: string; routes: Route[] }

export default function MapPage() {
  const event = useEvent();
  const [params, setParams] = useSearchParams();
  const show = params.get('show');
  const target = params.get('to')?.split(',').map(Number);
  const [from, setFrom] = useState<Picked | null>(null);
  const [to, setTo] = useState<Picked | null>(target?.length === 2 && target.every(Number.isFinite)
    ? { name: params.get('name') ?? 'Chosen place', at: [target[0], target[1]] } : null);
  const [picking, setPicking] = useState<'from' | 'to'>(to ? 'from' : 'to');
  const [mode, setMode] = useState('walk');
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [chosen, setChosen] = useState(0);
  const places = useApi<Place[]>(show ? `/places?category=${show}` : null);
  const crowd = useApi<{ zones: ZoneCrowd[] }>('/crowd', 60_000);
  const camps = useApi<Camp[]>('/camps');
  const [lastTrip, setLastTrip] = useStored<SavedTrip | null>('trinetra-last-trip', null);
  const { busy, error, run } = useAction();
  const route = routes?.[chosen];

  const update = (set: (p: Picked) => void) => (place: Picked) => { set(place); setRoutes(null); };
  const pick = (at: Point) => {
    const place = { name: `${at[0].toFixed(5)}, ${at[1].toFixed(5)}`, at };
    if (picking === 'from') update(setFrom)(place);
    else { update(setTo)(place); setPicking('from'); }
  };
  const find = () => from && to && void run(async () => {
    setRoutes(null);
    const found = await api<Route[]>('/route', { json: {
      from_lat: from.at[0], from_lon: from.at[1], to_lat: to.at[0], to_lon: to.at[1], mode } });
    setRoutes(found);
    setChosen(0);
    setLastTrip({ from, to, mode, routes: found });
  });
  const openLastTrip = () => {
    if (!lastTrip) return;
    setFrom(lastTrip.from);
    setTo(lastTrip.to);
    setMode(lastTrip.mode);
    setRoutes(lastTrip.routes);
    setChosen(0);
  };
  const layer = (id: string) => setParams(id === show ? {} : { show: id }, { replace: true });

  return (
    <Page title="Map and routes" lead="Search, tap the map or use your location to choose two places. Routes that avoid crowded zones come first.">
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-4">
          <Card>
            <div className="space-y-3">
              <PlaceSearch label="From" value={from} onChange={update(setFrom)} />
              <PlaceSearch label="To" value={to} onChange={update(setTo)} />
              <div className="flex items-end gap-2">
                <div className="flex-1"><Field label="Travel by">
                  <select className="field" value={mode} onChange={(e) => { setMode(e.target.value); setRoutes(null); }}>
                    <option value="walk">Walking</option><option value="cycle">Bicycle</option>
                  </select></Field></div>
                <button type="button" className="btn btn-secondary px-3" aria-label="Swap places"
                  onClick={() => { setFrom(to); setTo(from); setRoutes(null); }}><ArrowUpDown size={16} /></button>
              </div>
              <Field label="A tap on the map sets">
                <select className="field" value={picking} onChange={(e) => setPicking(e.target.value as 'from' | 'to')}>
                  <option value="from">The starting place</option><option value="to">The destination</option>
                </select></Field>
              <button type="button" className="btn btn-primary w-full" disabled={!from || !to || busy} onClick={find}>{busy ? 'Finding routes…' : 'Find routes'}</button>
              {error && <Notice kind="error">{error}</Notice>}
              {lastTrip && !routes && <button type="button" className="btn btn-secondary w-full" onClick={openLastTrip}>Show my last route: {lastTrip.to.name}</button>}
            </div>
          </Card>
          {routes && <Card title="Routes">
            <div className="space-y-2">{routes.map((r, i) => (
              <button key={i} type="button" onClick={() => setChosen(i)} aria-pressed={i === chosen}
                className={`w-full rounded-lg border p-3 text-left text-sm ${i === chosen ? 'border-saffron-700 bg-saffron-50' : 'border-stone-200'}`}>
                <b>{r.minutes} min</b> · {distance(r.distance_m)} {i === 0 && routes.length > 1 && <span className="text-saffron-800">· suggested</span>}
                {r.crowded.length > 0 && <span className="mt-1 flex gap-1 text-red-900"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
                  Passes {r.crowded.map((z) => `${z.name} (${z.level})`).join(', ')}</span>}
              </button>))}</div>
            {route && route.gap_m > 100 && <div className="mt-3"><Notice kind="warning">The route ends {distance(route.gap_m)} from your destination, because no path is mapped closer.</Notice></div>}
            {route && <details className="mt-3 text-sm" open><summary className="cursor-pointer font-semibold">Directions</summary>
              {canSpeak && <button type="button" className="btn btn-secondary my-2" onClick={() => speak(route.steps.map((s) => s.text).join('. '), 'en')}><Volume2 size={16} /> Read aloud</button>}
              <ol className="max-h-64 list-decimal space-y-1 overflow-auto pl-6">{route.steps.map((s, i) => <li key={i}>{s.text} {s.distance_m > 0 && <span className="text-stone-600">{distance(s.distance_m)}</span>}</li>)}</ol></details>}
          </Card>}
          <OfflineCard center={[event.lat, event.lon]} />
        </div>
        <div>
          <div className="mb-3 flex flex-wrap gap-2">{LAYERS.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={id === show} onClick={() => layer(id)}
              className={`rounded-full border px-3 py-1.5 text-sm ${id === show ? 'border-saffron-700 bg-saffron-700 text-white' : 'border-stone-300 bg-white'}`}>{name}</button>))}</div>
          <Map center={[event.lat, event.lon]} onPick={pick} className="h-[60dvh] min-h-96"
            fit={route ? route.path : from && to ? [from.at, to.at] : to ? [to.at] : from ? [from.at] : []}>
            {routes?.map((r, i) => i !== chosen && <Polyline key={`${i}-${chosen}`} positions={r.path} pathOptions={{ color: '#78716c', weight: 4 }} eventHandlers={{ click: () => setChosen(i) }} />)}
            {route && <Polyline key={`chosen-${chosen}`} positions={route.path} pathOptions={{ color: '#1d4ed8', weight: 5 }} />}
            {crowd.data?.zones.filter((z) => z.level).map((z) => <Dot key={z.id} at={[z.lat, z.lon]} radius={12} color={LEVEL_COLORS[z.level!]} label={`${z.name}: ${z.level} crowd`} />)}
            {camps.data?.filter((c) => c.is_open).map((c) => <Pin key={c.id} at={[c.lat, c.lon]} text="+" color="#b91c1c"><b>{c.name}</b><br />Medical camp, {c.beds_free} of {c.beds} beds free</Pin>)}
            {places.data?.map((p) => (
              <Dot key={p.id} at={[p.lat, p.lon]} color="#7c2d12" label={p.name ?? 'Unnamed'}>
                <b>{p.name ?? 'Unnamed'}</b>{p.address && <><br />{p.address}</>}{p.phone && <><br /><a href={`tel:${p.phone}`}>{p.phone}</a></>}{p.hours && <><br />{p.hours}</>}
                <br /><button type="button" className="mt-1 font-semibold text-saffron-800 underline" onClick={() => update(setTo)({ name: p.name ?? 'Chosen place', at: [p.lat, p.lon] })}>Go here</button>
              </Dot>))}
            {from && <Pin at={from.at} text="A" color="#1d4ed8">{from.name}</Pin>}
            {to && <Pin at={to.at} text="B">{to.name}</Pin>}
          </Map>
          <div className="mt-3 space-y-2 text-sm">
            {places.loading && <p className="text-stone-600">Loading places…</p>}
            {places.error && <Notice kind="error">{places.error}</Notice>}
            {places.data?.length === 0 && <Empty>No places of this kind are mapped near the event yet. There may still be some, so ask staff or volunteers on site.</Empty>}
            <p className="text-xs text-stone-600">Crowd colours come from cameras in the past 30 minutes. Live traffic is not available, and a road may be closed for the event. Check phone numbers and hours before relying on them.</p>
          </div>
        </div>
      </div>
    </Page>
  );
}

function OfflineCard({ center }: { center: Point }) {
  const [percent, setPercent] = useState(0);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => { savedMapDate().then(setSavedAt, () => null); }, []);
  const save = () => run(async () => {
    setPercent(0);
    setSavedAt(await saveForOffline(center, LAYERS.map(([id]) => id), setPercent));
  });
  return (
    <Card title="Use without a connection">
      <div className="space-y-3 text-sm">
        <p>Saves the map for 12 km around the event and the place lists on this device, about 15 MB. Your last route stays too. Finding a new route needs a connection.</p>
        <button type="button" className="btn btn-secondary w-full" disabled={busy} onClick={() => void save()}>
          <Download size={16} aria-hidden /> {busy ? `Saving, ${percent}%` : savedAt ? 'Update the saved map' : 'Save the map'}
        </button>
        {savedAt && !busy && !error && <Notice kind="success">Map saved on this device on {dateTime(savedAt)}.</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
      </div>
    </Card>
  );
}
