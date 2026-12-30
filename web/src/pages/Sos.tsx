import { useMemo, useState } from 'react';
import { MapView, type MapMarker } from '../components/MapView.tsx';
import { PlacePicker } from '../components/PlacePicker.tsx';
import { StatusSteps } from '../components/StatusSteps.tsx';
import { Button, buttonClass, ErrorNote, Field, Loading, Note, Page, useAction } from '../components/ui.tsx';
import { api, useData } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { dateTime } from '../lib/format.ts';
import { whereAmI, type Spot } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import { REQUEST_KINDS, STATUS_TEXT } from '../lib/medical.ts';
import type { MedicalRequest } from '../lib/types.ts';

const CLOSED = ['completed', 'cancelled'];

export default function Sos() {
  const { t } = useI18n();
  const { data, error, reload } = useData<MedicalRequest[]>('/medical/requests', 'medical');
  const active = data?.find((r) => !CLOSED.includes(r.status));
  const past = data?.filter((r) => CLOSED.includes(r.status)) ?? [];
  return (
    <Page title={t(active ? 'Help is being arranged' : 'Get medical help')}>
      <ErrorNote message={error} />
      {!data && !error && <Loading />}
      {active && <Active request={active} onChange={reload} />}
      {data && !active && <Ask onSent={reload} />}
      {past.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg">{t('Earlier requests')}</h2>
          <ul className="divide-y divide-stone-200 text-sm">
            {past.map((r) => (
              <li key={r.id} className="flex justify-between py-2">
                <span>
                  {t(REQUEST_KINDS[r.kind])}, {dateTime(r.created_at)}
                </span>
                <span className="text-stone-600">{t(STATUS_TEXT[r.status])}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

const CallNote = () => {
  const { t } = useI18n();
  return (
    <Note tone="warning">
      {t('This reaches the medical team of the event only. If nobody answers quickly, call 112.')}{' '}
      <a href="tel:112" className="font-bold underline">
        {t('Call 112')}
      </a>
    </Note>
  );
};

function Ask({ onSent }: { onSent: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [showMap, setShowMap] = useState(false);
  const { busy, error, run } = useAction();

  const send = (details: Record<string, unknown>) =>
    run(async () => {
      let place = spot;
      if (!place) {
        try {
          place = await whereAmI();
        } catch (problem) {
          setShowMap(true);
          throw problem;
        }
      }
      await api('/medical/requests', { json: { ...details, lat: place.lat, lon: place.lon } });
      onSent();
    });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => send({ kind: 'sos' })}
          className="w-full rounded-3xl bg-red-700 px-6 py-12 text-center text-white shadow-lg hover:bg-red-800 disabled:opacity-60"
        >
          <span className="block font-display text-5xl font-bold">SOS</span>
          <span className="mt-2 block text-lg">{t(busy ? 'Finding your location' : 'Send my location to the medical team')}</span>
        </button>
        <ErrorNote message={error && t(error)} />
        <CallNote />
        {showMap && <PlacePicker value={spot} onChange={setSpot} />}
      </div>
      <form
        className="card h-fit space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send(Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <h2 className="text-lg">{t('Book an ambulance with details')}</h2>
        <Field label={t('What happened?')}>
          <select name="kind" className="field">
            {Object.entries(REQUEST_KINDS)
              .filter(([id]) => id !== 'sos')
              .map(([id, label]) => (
                <option key={id} value={id}>
                  {t(label)}
                </option>
              ))}
          </select>
        </Field>
        <Field label={t('Details (optional)')} hint={t('Age, condition and how to reach you.')}>
          <textarea name="description" rows={3} maxLength={1000} className="field" />
        </Field>
        <Field label={t('Phone to call')}>
          <input name="phone" type="tel" maxLength={20} defaultValue={user?.phone} className="field" />
        </Field>
        {!showMap && (
          <Button look="quiet" onClick={() => setShowMap(true)}>
            {t('Choose the place on a map')}
          </Button>
        )}
        <Button type="submit" busy={busy} className="w-full">
          {t('Book an ambulance')}
        </Button>
      </form>
    </div>
  );
}

function Active({ request, onChange }: { request: MedicalRequest; onChange: () => void }) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const [sure, setSure] = useState(false);
  const van = request.ambulance;
  const markers = useMemo(() => {
    const list: MapMarker[] = [{ id: 'me', lat: request.lat, lon: request.lon, label: t('You'), colour: 'me', named: true }];
    if (van?.lat != null && van.lon != null)
      list.push({ id: 'van', lat: van.lat, lon: van.lon, label: van.name, colour: 'medical', named: true });
    return list;
  }, [request.lat, request.lon, van, t]);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card space-y-4">
        <StatusSteps status={request.status} />
        {request.eta_minutes !== null && (
          <p className="text-lg">
            {t('About {n} minutes away', { n: request.eta_minutes })}
            <span className="block text-sm text-stone-600">{t('A rough estimate from the distance. Crowds can make it longer.')}</span>
          </p>
        )}
        {van && (
          <p>
            <span className="notranslate font-semibold">{van.name}</span>{' '}
            {van.phone && (
              <a href={`tel:${van.phone}`} className={`${buttonClass('plain')} ml-2`}>
                {t('Call')} {van.phone}
              </a>
            )}
          </p>
        )}
        <CallNote />
        <ErrorNote message={error} />
        <Button
          look={sure ? 'danger' : 'quiet'}
          busy={busy}
          onClick={() =>
            sure
              ? run(async () => {
                  await api(`/medical/requests/${request.id}/cancel`, { method: 'POST' });
                  onChange();
                })
              : setSure(true)
          }
        >
          {t(sure ? 'Yes, I no longer need help' : 'Cancel request')}
        </Button>
      </section>
      <MapView label={t('Ambulance map')} centre={request} zoom={14} markers={markers} fit />
    </div>
  );
}
