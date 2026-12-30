import { useState } from 'react';
import { PlacePicker } from '../components/PlacePicker.tsx';
import { Button, Empty, ErrorNote, Field, Note, Page, useAction } from '../components/ui.tsx';
import { api, useData } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import type { Spot } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Advisory, User } from '../lib/types.ts';

export default function Admin() {
  const { t } = useI18n();
  return (
    <Page title={t('Admin')} intro={t('Notices, road closures and staff accounts.')}>
      <div className="grid gap-6 lg:grid-cols-2">
        <Broadcast />
        <Advisories />
        <Accounts />
      </div>
    </Page>
  );
}

function Broadcast() {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);
  return (
    <form
      className="card h-fit space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setSent(false);
        void run(async () => {
          await api('/alerts/broadcast', { json: Object.fromEntries(new FormData(form)) });
          form.reset();
          setSent(true);
        });
      }}
    >
      <h2 className="text-lg">{t('Send a notice to everyone')}</h2>
      <Field label={t('Title')}>
        <input name="title" required minLength={3} maxLength={160} className="field" />
      </Field>
      <Field label={t('Message')}>
        <textarea name="body" rows={3} maxLength={1000} className="field" />
      </Field>
      <Field label={t('Importance')}>
        <select name="severity" className="field">
          <option value="info">{t('info')}</option>
          <option value="warning">{t('warning')}</option>
          <option value="critical">{t('critical')}</option>
        </select>
      </Field>
      <ErrorNote message={error} />
      {sent && <Note tone="good">{t('Sent to everyone who is signed in, and shown to others when they open the app.')}</Note>}
      <Button type="submit" busy={busy}>
        {t('Send to everyone')}
      </Button>
    </form>
  );
}

function Advisories() {
  const { t } = useI18n();
  const { data, reload } = useData<Advisory[]>('/advisories');
  const { busy, error, setError, run } = useAction();
  const [spot, setSpot] = useState<Spot | null>(null);
  return (
    <section className="card space-y-4">
      <h2 className="text-lg">{t('Closures and diversions')}</h2>
      {data?.length === 0 && <Empty>{t('Nothing on the map.')}</Empty>}
      <ul className="divide-y divide-stone-100">
        {data?.map((a) => (
          <li key={a.id} className="flex items-center gap-2 py-2 text-sm">
            <span className="mr-auto">
              <span className="notranslate font-semibold">{a.title}</span> ({t(a.kind)})
            </span>
            <Button
              look="quiet"
              busy={busy}
              onClick={() =>
                run(async () => {
                  await api(`/advisories/${a.id}`, { method: 'DELETE' });
                  reload();
                })
              }
            >
              {t('Remove')}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (!spot) return setError(t('Choose the place first.'));
          void run(async () => {
            await api('/advisories', { json: { ...Object.fromEntries(new FormData(form)), lat: spot.lat, lon: spot.lon } });
            form.reset();
            setSpot(null);
            reload();
          });
        }}
      >
        <Field label={t('Kind')} hint={t('Routes stay away from closures.')}>
          <select name="kind" className="field">
            <option value="closure">{t('closure')}</option>
            <option value="diversion">{t('diversion')}</option>
            <option value="notice">{t('notice')}</option>
          </select>
        </Field>
        <Field label={t('What people should know')}>
          <input name="title" required minLength={3} maxLength={120} className="field" />
        </Field>
        <PlacePicker value={spot} onChange={setSpot} />
        <ErrorNote message={error} />
        <Button type="submit" busy={busy}>
          {t('Put on the map')}
        </Button>
      </form>
    </section>
  );
}

function Accounts() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { data, error, reload } = useData<User[]>('/users');
  const { busy, error: actionError, run } = useAction();
  return (
    <section className="card lg:col-span-2">
      <h2 className="mb-3 text-lg">{t('Accounts')}</h2>
      <ErrorNote message={error ?? actionError} />
      <ul className="divide-y divide-stone-100">
        {data?.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span className="notranslate mr-auto">
              <span className="font-semibold">{row.name}</span> <span className="text-stone-600">{row.email}</span>
            </span>
            <select
              aria-label={`${t('Role of')} ${row.name}`}
              className="rounded-lg border border-stone-300 px-3 py-2"
              value={row.role}
              disabled={busy || row.id === user?.id}
              onChange={(e) =>
                run(async () => {
                  await api(`/users/${row.id}`, { method: 'PATCH', json: { role: e.target.value } });
                  reload();
                })
              }
            >
              <option value="pilgrim">{t('pilgrim')}</option>
              <option value="medical">{t('medical')}</option>
              <option value="admin">{t('admin')}</option>
            </select>
          </li>
        ))}
      </ul>
    </section>
  );
}
