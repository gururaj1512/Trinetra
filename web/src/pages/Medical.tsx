import { useMemo, useState } from 'react';
import { MapView, type MapMarker } from '../components/MapView.tsx';
import { Badge, Button, buttonClass, Empty, ErrorNote, Field, Loading, Page, Tabs, useAction } from '../components/ui.tsx';
import { api, useData } from '../lib/api.ts';
import { timeAgo } from '../lib/format.ts';
import { formatDistance, metresBetween } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import { REQUEST_KINDS, STATUS_TEXT } from '../lib/medical.ts';
import { usePlaces } from '../lib/places.ts';
import { useSharing } from '../lib/sharing.tsx';
import type { Ambulance, MedicalRequest, RequestStatus } from '../lib/types.ts';

const NEXT: Partial<Record<RequestStatus, [RequestStatus, string]>> = {
  assigned: ['en_route', 'Ambulance has left'],
  en_route: ['arrived', 'Ambulance has arrived'],
  arrived: ['completed', 'Complete'],
};

export default function Medical() {
  const { t } = useI18n();
  const { event } = usePlaces();
  const [tab, setTab] = useState<'open' | 'closed' | 'fleet'>('open');
  const { data: requests, error, reload } = useData<MedicalRequest[]>('/medical/requests', 'medical');
  const { data: fleet, reload: reloadFleet } = useData<Ambulance[]>('/medical/ambulances', 'medical');
  const isOpen = (r: MedicalRequest) => r.status !== 'completed' && r.status !== 'cancelled';
  const open = requests?.filter(isOpen).reverse() ?? [];
  const shown = tab === 'closed' ? requests?.filter((r) => !isOpen(r)) : open;
  const refresh = () => {
    reload();
    reloadFleet();
  };

  const markers = useMemo(() => {
    const list: MapMarker[] = [];
    for (const van of fleet ?? [])
      if (van.lat !== null && van.lon !== null)
        list.push({ id: `v${van.id}`, lat: van.lat, lon: van.lon, label: van.name, colour: van.busy ? 'warning' : 'good', named: true });
    for (const r of requests ?? [])
      if (r.status !== 'completed' && r.status !== 'cancelled')
        list.push({ id: `r${r.id}`, lat: r.lat, lon: r.lon, label: r.requester, colour: 'medical', named: true });
    return list;
  }, [fleet, requests]);

  return (
    <Page title={t('Medical')}>
      <div className="mb-6 grid grid-cols-3 gap-3">
        {[
          ['Waiting', open.filter((r) => r.status === 'pending').length],
          ['In progress', open.filter((r) => r.status !== 'pending').length],
          ['Free ambulances', fleet?.filter((v) => v.active && !v.busy).length ?? 0],
        ].map(([label, value]) => (
          <div key={label} className="card">
            <p className="text-sm text-stone-600">{t(String(label))}</p>
            <p className="font-display text-3xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <ErrorNote message={error} />
      <div className="mb-6">
        <MapView label={t('Requests and ambulances')} centre={event} zoom={12} markers={markers} fit className="h-80" />
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['open', `${t('Open requests')} (${open.length})`],
          ['closed', t('Closed')],
          ['fleet', t('Ambulances')],
        ]}
      />
      {tab === 'fleet' ? (
        <Fleet fleet={fleet} onChange={reloadFleet} />
      ) : !requests && !error ? (
        <Loading />
      ) : shown?.length ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {shown.map((r) => (
            <RequestCard key={r.id} request={r} fleet={fleet ?? []} onChange={refresh} />
          ))}
        </ul>
      ) : (
        <Empty>{t('No requests.')}</Empty>
      )}
    </Page>
  );
}

function RequestCard({ request, fleet, onChange }: { request: MedicalRequest; fleet: Ambulance[]; onChange: () => void }) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const post = (path: string, json: unknown) =>
    run(async () => {
      await api(`/medical/requests/${request.id}/${path}`, { json });
      onChange();
    });
  const away = (van: Ambulance) =>
    van.lat === null || van.lon === null ? Infinity : metresBetween(request, { lat: van.lat, lon: van.lon });
  const free = fleet.filter((v) => v.active && !v.busy).sort((a, b) => away(a) - away(b));
  const next = NEXT[request.status];

  return (
    <li className="card space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-base">{t(REQUEST_KINDS[request.kind])}</h3>
        <Badge tone={request.status === 'pending' ? 'critical' : 'info'}>{t(STATUS_TEXT[request.status])}</Badge>
      </div>
      <p className="notranslate">
        <strong>{request.requester}</strong>, {timeAgo(request.created_at)}
        {request.description && <span className="block text-stone-700">{request.description}</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        {request.phone && (
          <a className={buttonClass('plain')} href={`tel:${request.phone}`}>
            {t('Call')} {request.phone}
          </a>
        )}
        <a
          className={buttonClass('plain')}
          target="_blank"
          rel="noreferrer"
          href={`https://www.openstreetmap.org/?mlat=${request.lat}&mlon=${request.lon}#map=17/${request.lat}/${request.lon}`}
        >
          {t('Open the place in a map')}
        </a>
      </div>
      {request.ambulance && (
        <p>
          <span className="notranslate font-semibold">{request.ambulance.name}</span>
          {request.eta_minutes !== null && `, ${t('About {n} minutes away', { n: request.eta_minutes })}`}
        </p>
      )}
      {request.status === 'pending' && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void post('assign', { ambulance_id: Number(new FormData(e.currentTarget).get('van')) });
          }}
        >
          <select name="van" required aria-label={t('Ambulance')} className="field notranslate">
            {free.length === 0 && <option value="">{t('No free ambulance')}</option>}
            {free.map((van) => (
              <option key={van.id} value={van.id}>
                {van.name}
                {Number.isFinite(away(van)) && ` (${formatDistance(away(van))})`}
              </option>
            ))}
          </select>
          <Button type="submit" busy={busy} disabled={free.length === 0}>
            {t('Send')}
          </Button>
        </form>
      )}
      {next && (
        <Button busy={busy} onClick={() => post('status', { status: next[0] })}>
          {t(next[1])}
        </Button>
      )}
      <ErrorNote message={error} />
    </li>
  );
}

function Fleet({ fleet, onChange }: { fleet?: Ambulance[]; onChange: () => void }) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const { ambulanceId, shareAsAmbulance, error: shareError } = useSharing();
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_20rem]">
      <div>
        <ErrorNote message={shareError} />
        {fleet?.length === 0 && <Empty>{t('No ambulances yet.')}</Empty>}
        <ul className="divide-y divide-stone-200">
          {fleet?.map((van) => (
            <li key={van.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="mr-auto">
                <p className="notranslate font-semibold">{van.name}</p>
                <p className="text-stone-600">
                  {van.phone && `${van.phone}, `}
                  {van.located_at ? `${t('position')} ${timeAgo(van.located_at)}` : t('position unknown')}
                </p>
              </div>
              <Badge tone={van.busy ? 'warning' : 'good'}>{t(van.busy ? 'On a request' : 'Free')}</Badge>
              <Button look="plain" onClick={() => shareAsAmbulance(ambulanceId === van.id ? null : van.id)}>
                {t(ambulanceId === van.id ? 'Stop sending position' : 'I am in this ambulance')}
              </Button>
              <Button
                look="quiet"
                busy={busy}
                onClick={() =>
                  run(async () => {
                    await api(`/medical/ambulances/${van.id}`, { method: 'DELETE' });
                    onChange();
                  })
                }
              >
                {t('Remove')}
              </Button>
            </li>
          ))}
        </ul>
      </div>
      <form
        className="card h-fit space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          void run(async () => {
            await api('/medical/ambulances', { json: Object.fromEntries(new FormData(form)) });
            form.reset();
            onChange();
          });
        }}
      >
        <h2 className="text-lg">{t('Add an ambulance')}</h2>
        <Field label={t('Name or number')}>
          <input name="name" required minLength={2} maxLength={40} className="field" />
        </Field>
        <Field label={t('Crew phone')}>
          <input name="phone" type="tel" maxLength={20} className="field" />
        </Field>
        <ErrorNote message={error} />
        <Button type="submit" busy={busy}>
          {t('Add')}
        </Button>
      </form>
    </div>
  );
}
