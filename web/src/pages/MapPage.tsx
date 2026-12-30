import { Car, Download, Footprints, LocateFixed, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MapView, type MapMarker } from '../components/MapView.tsx';
import { Button, ErrorNote, LevelBadge, Note, Page, useAction } from '../components/ui.tsx';
import { api, useData } from '../lib/api.ts';
import { timeAgo, walkTime } from '../lib/format.ts';
import { formatDistance, whereAmI, type Spot } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import { saveMap } from '../lib/offline.ts';
import { usePlaces } from '../lib/places.ts';
import type { Advisory, Hospital, Place, Route, Zone } from '../lib/types.ts';

interface Target extends Spot {
  name: string;
}
interface SavedRoute {
  route: Route;
  target: Target;
  from: Spot;
}

const LEVEL_COLOUR = { low: 'good', moderate: 'warning', high: 'serious', critical: 'critical' } as const;
const LAST_ROUTE = 'last-route';

function lastRoute(): SavedRoute | null {
  try {
    return JSON.parse(localStorage.getItem(LAST_ROUTE) ?? 'null');
  } catch {
    return null;
  }
}

export default function MapPage() {
  const { t, language } = useI18n();
  const { event, places } = usePlaces();
  const { data: zones } = useData<Zone[]>('/zones', 'zone');
  const { data: advisories } = useData<Advisory[]>('/advisories');
  const [saved] = useState(lastRoute);
  const [me, setMe] = useState<Spot | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [result, setResult] = useState<SavedRoute | null>(null);
  const [mode, setMode] = useState<Route['mode']>('foot');
  const [hospitals, setHospitals] = useState<Hospital[] | null>(null);
  const [text, setText] = useState('');
  const [found, setFound] = useState<Place[] | null>(null);
  const { busy, error, setError, run } = useAction();
  const nameOf = (place: Place) => (language === 'hi' && place.name_hi) || place.name;

  const choose = (place: Target) => {
    setTarget(place);
    setResult(null);
    setError('');
  };

  const measured = useMemo(() => zones?.filter((z) => z.level) ?? [], [zones]);
  const markers = useMemo(() => {
    const pick = (place: Target) => () => {
      setTarget(place);
      setResult(null);
    };
    const list: MapMarker[] = places.map((p, i) => ({
      ...p,
      id: `p${i}`,
      label: (language === 'hi' && p.name_hi) || p.name,
      colour: p.kind === 'hospital' ? 'medical' : 'place',
      onClick: pick(p),
    }));
    hospitals?.forEach((h, i) => list.push({ ...h, id: `h${i}`, label: h.name, colour: 'medical', onClick: pick(h) }));
    measured.forEach((z) =>
      list.push({ ...z, id: `z${z.id}`, label: `${z.name}: ${t(z.level!)}`, colour: LEVEL_COLOUR[z.level!], named: true }),
    );
    advisories?.forEach((a) => list.push({ ...a, id: `a${a.id}`, label: a.title, colour: a.kind === 'closure' ? 'critical' : 'warning', named: true }));
    if (target) list.push({ ...target, id: 'target', label: target.name, colour: 'serious', named: true });
    if (me) list.push({ ...me, id: 'me', label: t('You'), colour: 'me', named: true });
    return list;
  }, [places, hospitals, measured, advisories, target, me, language, t]);

  const locate = async () => {
    const spot = await whereAmI();
    setMe(spot);
    return spot;
  };

  const plan = (to: Target, by: Route['mode']) =>
    run(async () => {
      setMode(by);
      const from = me ?? (await locate());
      const route = await api<Route>(`/map/route?from_lat=${from.lat}&from_lon=${from.lon}&to_lat=${to.lat}&to_lon=${to.lon}&mode=${by}`);
      const next = { route, target: { name: to.name, lat: to.lat, lon: to.lon }, from };
      setResult(next);
      localStorage.setItem(LAST_ROUTE, JSON.stringify(next));
    });

  const search = () =>
    run(async () => {
      setFound(null);
      setFound(await api<Place[]>(`/map/search?q=${encodeURIComponent(text.trim())}`));
    });

  const nearHospitals = () =>
    run(async () => {
      const from = me ?? (await locate().catch(() => event));
      setHospitals(await api<Hospital[]>(`/map/hospitals?lat=${from.lat}&lon=${from.lon}`));
    });

  const groups = [...new Set(places.map((p) => p.kind))].map((kind): [string, Place[]] => [kind, places.filter((p) => p.kind === kind)]);

  return (
    <Page title={t('Map')} intro={t('Choose a place, then ask for a route. Routes avoid closures and dense crowds where another way exists.')}>
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="order-2 space-y-4 lg:order-1">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void search();
            }}
          >
            <input
              type="search"
              className="field"
              minLength={3}
              required
              aria-label={t('Search a place')}
              placeholder={t('Search a place')}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" busy={busy} aria-label={t('Search')}>
              <Search className="size-4" aria-hidden />
            </Button>
          </form>
          <div className="flex flex-wrap gap-2">
            <Button look="plain" onClick={() => run(locate)}>
              <LocateFixed className="size-4" aria-hidden /> {t('My location')}
            </Button>
            <Button look="plain" onClick={nearHospitals}>
              {t('Hospitals near me')}
            </Button>
          </div>
          <ErrorNote message={error && t(error)} />
          {found && (
            <PlaceList
              title={t(found.length ? 'Search results' : 'Nothing found.')}
              rows={found.map((p) => ({ ...p, name: nameOf(p), note: p.detail }))}
              onChoose={choose}
            />
          )}
          {target && (
            <section className="card space-y-3">
              <h2 className="notranslate text-lg">{target.name}</h2>
              <div className="flex gap-2">
                <Button busy={busy && mode === 'foot'} onClick={() => plan(target, 'foot')}>
                  <Footprints className="size-4" aria-hidden /> {t('Walk')}
                </Button>
                <Button look="plain" busy={busy && mode === 'car'} onClick={() => plan(target, 'car')}>
                  <Car className="size-4" aria-hidden /> {t('Drive')}
                </Button>
              </div>
            </section>
          )}
          {result && <Directions result={result} />}
          {!result && saved && (
            <Button look="plain" onClick={() => setResult(saved)}>
              {t('Show my last route')}: <span className="notranslate">{saved.target.name}</span>
            </Button>
          )}
          {hospitals && (
            <PlaceList
              title={t(hospitals.length ? 'Hospitals near you' : 'No hospital found nearby.')}
              rows={hospitals.map((h) => ({ ...h, note: `${h.distance_km} km${h.phone ? `, ${h.phone}` : ''}` }))}
              onChoose={choose}
            />
          )}
          {groups.map(([kind, rows]) => (
            <details key={kind} className="card">
              <summary className="font-semibold">
                {t(`kind:${kind}`)} ({rows.length})
              </summary>
              <PlaceList rows={rows.map((p) => ({ ...p, name: nameOf(p) }))} onChoose={choose} />
            </details>
          ))}
          <OfflineBox centre={event} />
        </div>
        <div className="order-1 space-y-4 lg:order-2">
          <MapView
            label={t('Map')}
            centre={target ?? me ?? event}
            markers={markers}
            route={result?.route.geometry ?? null}
            className="h-[55dvh] lg:h-[70dvh]"
            onPick={(spot) => choose({ ...spot, name: t('Chosen place') })}
          />
          {measured.length > 0 && (
            <ul className="flex flex-wrap gap-3 text-sm">
              {measured.map((zone) => (
                <li key={zone.id} className="flex items-center gap-2">
                  <span className="notranslate">{zone.name}</span> <LevelBadge level={zone.level} />
                  {zone.measured_at && <span className="text-stone-600">{timeAgo(zone.measured_at)}</span>}
                </li>
              ))}
            </ul>
          )}
          {advisories?.map((a) => (
            <Note key={a.id} tone={a.kind === 'closure' ? 'critical' : 'warning'}>
              <span className="notranslate">{a.title}</span>
            </Note>
          ))}
        </div>
      </div>
    </Page>
  );
}

function PlaceList({ title, rows, onChoose }: {
  title?: string;
  rows: (Target & { note?: string })[];
  onChoose: (place: Target) => void;
}) {
  return (
    <section className={title ? 'card' : 'mt-2'}>
      {title && <h2 className="mb-1 text-base">{title}</h2>}
      <ul className="notranslate max-h-72 divide-y divide-stone-100 overflow-auto">
        {rows.map((row, i) => (
          <li key={i}>
            <button type="button" className="w-full rounded px-1 py-2.5 text-left text-sm hover:bg-saffron-50" onClick={() => onChoose(row)}>
              <span className="font-medium">{row.name}</span>
              {row.note && <span className="block text-stone-600">{row.note}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function stepText(step: Route['steps'][number], t: (text: string) => string): string {
  if (step.type === 'arrive') return t('Arrive');
  if (step.type === 'depart') return t('Start');
  if (step.type.includes('roundabout') || step.type === 'rotary') return t('Go through the roundabout');
  if (step.turn === 'uturn') return t('Turn around');
  if (step.turn.includes('left')) return t('Turn left');
  if (step.turn.includes('right')) return t('Turn right');
  return t('Go straight');
}

function Directions({ result: { route, target } }: { result: SavedRoute }) {
  const { t } = useI18n();
  return (
    <section className="card space-y-3">
      <h2 className="text-lg">
        {t('To')} <span className="notranslate">{target.name}</span>
      </h2>
      <p>
        <strong>{walkTime(route.duration_s)}</strong>, {formatDistance(route.distance_m)}, {t(route.mode === 'foot' ? 'walking' : 'driving')}
      </p>
      <p className="text-sm text-stone-600">{t('Crowds can make it longer.')}</p>
      {route.warnings.map((warning) => (
        <Note key={warning} tone="warning">
          {t('No way around')}: <span className="notranslate">{warning}</span>
        </Note>
      ))}
      {route.avoided.map((avoided) => (
        <Note key={avoided} tone="good">
          {t('This route avoids')}: <span className="notranslate">{avoided}</span>
        </Note>
      ))}
      <ol className="max-h-72 list-decimal space-y-1 overflow-auto pl-6 text-sm">
        {route.steps.map((step, i) => (
          <li key={i}>
            {stepText(step, t)}
            {step.road && <span className="notranslate"> ({step.road})</span>}
            {step.distance_m > 0 && <span className="text-stone-600">, {formatDistance(step.distance_m)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function OfflineBox({ centre }: { centre: Spot }) {
  const { t } = useI18n();
  const [percent, setPercent] = useState<number | null>(null);
  const { busy, error, run } = useAction();
  return (
    <section className="card space-y-3 text-sm">
      <h2 className="text-base">{t('Use without a connection')}</h2>
      <p className="text-stone-600">
        {t('Saves the map 12 km around the event. The place list and your last route also stay available. New routes and live crowd levels need a connection.')}
      </p>
      <Button look="plain" busy={busy} onClick={() => run(() => saveMap(centre, setPercent))}>
        <Download className="size-4" aria-hidden />
        {percent === null ? t('Save the map') : percent < 100 ? `${percent}%` : t('Map saved')}
      </Button>
      <ErrorNote message={error && t(error)} />
    </section>
  );
}
