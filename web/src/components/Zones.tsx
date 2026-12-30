import { useState } from 'react';
import { api, useData } from '../lib/api.ts';
import { timeAgo } from '../lib/format.ts';
import type { Spot } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { CameraZone } from '../lib/types.ts';
import { LineChart } from './LineChart.tsx';
import { PlacePicker } from './PlacePicker.tsx';
import { Button, Empty, ErrorNote, Field, LevelBadge, Loading, useAction } from './ui.tsx';

export function Zones({ zones, onChange }: { zones?: CameraZone[]; onChange: () => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<CameraZone | 'new' | null>(null);
  if (!zones) return <Loading />;
  return (
    <div className="space-y-4">
      {editing ? (
        <ZoneForm
          key={editing === 'new' ? 'new' : editing.id}
          zone={editing === 'new' ? undefined : editing}
          onDone={() => {
            setEditing(null);
            onChange();
          }}
        />
      ) : (
        <Button onClick={() => setEditing('new')}>{t('Add a zone')}</Button>
      )}
      {zones.length === 0 && <Empty>{t('Add the places you want to watch, such as a gate or a ghat.')}</Empty>}
      <ul className="grid gap-4 md:grid-cols-2">
        {zones.map((zone) => (
          <ZoneCard key={zone.id} zone={zone} onEdit={() => setEditing(zone)} />
        ))}
      </ul>
    </div>
  );
}

function ZoneCard({ zone, onEdit }: { zone: CameraZone; onEdit: () => void }) {
  const { t } = useI18n();
  const { data: history } = useData<{ people: number; measured_at: string }[]>(`/zones/${zone.id}/history`, 'zone');
  return (
    <li className="card space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="notranslate mr-auto text-lg">{zone.name}</h3>
        <LevelBadge level={zone.level} />
        <Button look="quiet" onClick={onEdit}>
          {t('Edit')}
        </Button>
      </div>
      {zone.measured_at && (
        <p className="text-sm">
          {t('{n} people in view', { n: zone.people ?? 0 })}
          {zone.density !== null && `, ${zone.density} ${t('per m²')}`}
          <span className="text-stone-600">, {timeAgo(zone.measured_at)}</span>
        </p>
      )}
      {zone.camera_url && (
        <>
          <ErrorNote message={zone.camera_error} />
          {zone.measured_at && !zone.camera_error && (
            <img
              src={`/api/zones/${zone.id}/picture?at=${zone.measured_at}`}
              alt={t('Latest camera picture')}
              className="rounded-xl"
              onError={(e) => (e.currentTarget.hidden = true)}
              onLoad={(e) => (e.currentTarget.hidden = false)}
            />
          )}
        </>
      )}
      {history && history.length > 1 && (
        <LineChart
          title={t('Last 24 hours')}
          unit={t('people')}
          points={history.map((r) => ({
            label: new Date(r.measured_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
            value: r.people,
          }))}
        />
      )}
    </li>
  );
}

function ZoneForm({ zone, onDone }: { zone?: CameraZone; onDone: () => void }) {
  const { t } = useI18n();
  const [spot, setSpot] = useState<Spot | null>(zone ?? null);
  const [sure, setSure] = useState(false);
  const { busy, error, setError, run } = useAction();
  const path = zone ? `/zones/${zone.id}` : '/zones';
  return (
    <form
      className="card grid gap-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!spot) return setError(t('Choose the place first.'));
        const data = new FormData(e.currentTarget);
        const area = data.get('area');
        const json = {
          name: data.get('name'),
          camera_url: data.get('camera_url'),
          visible_area_m2: area ? Number(area) : null,
          lat: spot.lat,
          lon: spot.lon,
        };
        void run(() => api(path, { method: zone ? 'PUT' : 'POST', json })).then((ok) => ok && onDone());
      }}
    >
      <div className="space-y-4">
        <Field label={t('Name')}>
          <input name="name" required minLength={2} maxLength={80} defaultValue={zone?.name} className="field" />
        </Field>
        <Field label={t('Ground the camera sees, in m² (optional)')} hint={t('Needed for people per square metre, the most reliable crowd level.')}>
          <input name="area" type="number" min={1} max={1000000} step="any" defaultValue={zone?.visible_area_m2 ?? ''} className="field" />
        </Field>
        <Field label={t('Camera address (optional)')} hint={t('An rtsp or http address. One frame is checked every 10 seconds. Only admins can see it.')}>
          <input name="camera_url" pattern="(rtsps?|https?)://.+" maxLength={300} defaultValue={zone?.camera_url} placeholder="rtsp://" className="field" />
        </Field>
        <ErrorNote message={error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" busy={busy}>
            {t('Save')}
          </Button>
          <Button look="plain" onClick={onDone}>
            {t('Cancel')}
          </Button>
          {zone && (
            <Button
              look={sure ? 'danger' : 'quiet'}
              onClick={() => (sure ? run(() => api(path, { method: 'DELETE' })).then((ok) => ok && onDone()) : setSure(true))}
            >
              {t(sure ? 'Yes, delete this zone' : 'Delete')}
            </Button>
          )}
        </div>
      </div>
      <PlacePicker value={spot} onChange={setSpot} />
    </form>
  );
}
