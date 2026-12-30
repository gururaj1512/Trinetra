import { useState } from 'react';
import { AnalysisCard } from '../components/AnalysisCard.tsx';
import { LiveCamera } from '../components/LiveCamera.tsx';
import { Zones } from '../components/Zones.tsx';
import { Button, Empty, ErrorNote, Field, Loading, Note, Page, Tabs, useAction } from '../components/ui.tsx';
import { api, useData } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Analysis, CameraZone } from '../lib/types.ts';

export const CHECKS = [
  ['crowd', 'Count people'],
  ['faces', 'Look for missing people'],
  ['weapons', 'Look for guns and blades'],
] as const;

export default function Monitoring() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'zones' | 'footage' | 'live'>('zones');
  const { data: zones, reload } = useData<CameraZone[]>('/zones/cameras', 'zone');
  return (
    <Page title={t('Monitoring')} intro={t('One place for crowd levels, faces and weapons, from cameras or uploaded files.')}>
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['zones', t('Zones and cameras')],
          ['footage', t('Check a file')],
          ['live', t('This device')],
        ]}
      />
      {tab === 'zones' && <Zones zones={zones} onChange={reload} />}
      {tab === 'footage' && <Footage zones={zones ?? []} />}
      {tab === 'live' && <LiveCamera zones={zones ?? []} />}
      <div className="mt-8">
        <Limits />
      </div>
    </Page>
  );
}

function Footage({ zones }: { zones: CameraZone[] }) {
  const { t } = useI18n();
  const { data, error, reload } = useData<Analysis[]>('/analyses', 'analysis');
  const { busy, error: sendError, run } = useAction();
  const names = new Map(zones.map((z) => [z.id, z.name]));

  const send = (form: HTMLFormElement) =>
    run(async () => {
      const data = new FormData(form);
      const checks = data.getAll('check').join(',');
      if (!checks) throw new Error(t('Choose at least one check.'));
      data.delete('check');
      data.set('checks', checks);
      const at = data.get('recorded_at');
      if (at) data.set('recorded_at', new Date(String(at)).toISOString());
      else data.delete('recorded_at');
      if (!data.get('zone_id')) data.delete('zone_id');
      await api('/analyses', { form: data });
      form.reset();
      reload();
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <form
        className="card h-fit space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send(e.currentTarget);
        }}
      >
        <Field label={t('Photo or video')} hint={t('Up to 200 MB. The file is deleted after the check.')}>
          <input name="file" type="file" required accept="image/*,video/*" className="field file:mr-3 file:rounded file:border-0 file:bg-saffron-100 file:px-2 file:py-1" />
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">{t('Checks')}</legend>
          {CHECKS.map(([id, label]) => (
            <label key={id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="check" value={id} defaultChecked className="size-5 accent-saffron-700" /> {t(label)}
            </label>
          ))}
        </fieldset>
        <Field label={t('Zone')} hint={t('Updates the crowd level of this zone.')}>
          <select name="zone_id" className="field">
            <option value="">{t('None')}</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('Counting detail')} hint={t('Fine finds more small, distant people but takes about twice as long.')}>
          <select name="detail" defaultValue="standard" className="field">
            <option value="fast">{t('Fast')}</option>
            <option value="standard">{t('Standard')}</option>
            <option value="dense">{t('Fine')}</option>
          </select>
        </Field>
        <Field label={t('Recorded at (optional)')} hint={t('Used for the time of every sighting.')}>
          <input name="recorded_at" type="datetime-local" className="field" />
        </Field>
        <ErrorNote message={sendError} />
        <Button type="submit" busy={busy} className="w-full">
          {t('Start the check')}
        </Button>
      </form>
      <div className="min-w-0 space-y-4">
        <ErrorNote message={error} />
        {!data && !error && <Loading />}
        {data?.length === 0 && <Empty>{t('No file has been checked yet.')}</Empty>}
        {data?.map((item, i) => (
          <AnalysisCard key={item.id} item={item} zone={item.zone_id ? names.get(item.zone_id) : undefined} open={i === 0} onChange={reload} />
        ))}
      </div>
    </div>
  );
}

function Limits() {
  const { t } = useI18n();
  return (
    <Note>
      <p className="font-semibold">{t('What to expect')}</p>
      <ul className="list-disc pl-5">
        <li>{t('Counts are estimates. In tests on 40 busy photos (17 to 84 people) they were off by 9 on average, mostly too low.')}</li>
        <li>{t('In very dense crowds, where only heads are visible, the count is clearly too low.')}</li>
        <li>{t('Weapon alerts miss weapons and raise false alarms. Always look at the picture first.')}</li>
      </ul>
    </Note>
  );
}
