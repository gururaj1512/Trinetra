import { LineChart } from '../components/LineChart.tsx';
import { ErrorNote, LevelBadge, Loading, Note, Page } from '../components/ui.tsx';
import { useData } from '../lib/api.ts';
import { shortDate } from '../lib/format.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Outlook } from '../lib/types.ts';

const hour = (iso: string) => iso.slice(11, 16);

export default function Hazards() {
  const { t } = useI18n();
  const { data, error } = useData<Outlook>('/hazards', 'zone');
  return (
    <Page
      title={t('Hazards')}
      intro={t('Public weather, river and earthquake data, rated with fixed limits. Official warnings always come first.')}
    >
      <ErrorNote message={error} />
      {!data && !error && <Loading />}
      {data && (
        <div className="space-y-6">
          {data.hazards.length > 0 && (
            <section className="card flex flex-wrap items-center gap-4">
              <div className="mr-auto">
                <h2 className="text-lg">{t('Overall level')}</h2>
                <p className="text-sm text-stone-600">{data.summary}</p>
              </div>
              <LevelBadge level={data.level} />
            </section>
          )}
          {data.unavailable.length > 0 && (
            <Note tone="warning">
              {t('Not available right now')}: {data.unavailable.map((name) => t(name)).join(', ')}
            </Note>
          )}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.hazards.map((hazard) => (
              <li key={hazard.kind} className="card">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base">{t(`hazard:${hazard.kind}`)}</h3>
                  <LevelBadge level={hazard.level} />
                </div>
                <p className="mt-2 font-medium">{hazard.value}</p>
                {hazard.advice && <p className="mt-2 text-sm">{hazard.advice}</p>}
                <p className="mt-2 text-sm text-stone-600">{hazard.reason}</p>
                <p className="text-sm text-stone-600">{hazard.source}</p>
              </li>
            ))}
          </ul>
          <div className="grid gap-4 lg:grid-cols-2">
            {data.hours.length > 1 && (
              <>
                <section className="card">
                  <LineChart
                    title={t('Temperature, next 24 hours')}
                    unit="°C"
                    fromZero={false}
                    points={data.hours.map((h) => ({ label: hour(h.time), value: h.temperature }))}
                  />
                </section>
                <section className="card">
                  <LineChart
                    title={t('Rain, next 24 hours')}
                    unit="mm"
                    digits={1}
                    points={data.hours.map((h) => ({ label: hour(h.time), value: h.rain }))}
                  />
                </section>
              </>
            )}
            {data.river.length > 1 && (
              <section className="card">
                <LineChart
                  title={t('River flow, last 30 days and next 7')}
                  unit="m³/s"
                  points={data.river.map((r) => ({ label: shortDate(r.date), value: r.flow, forecast: r.forecast }))}
                />
              </section>
            )}
            {data.earthquakes.length > 0 && (
              <section className="card">
                <h3 className="mb-2 text-base">{t('Earthquakes within 500 km, last 30 days')}</h3>
                <ul className="divide-y divide-stone-100 text-sm">
                  {data.earthquakes.map((quake) => (
                    <li key={quake.time} className="flex justify-between gap-3 py-2">
                      <span>
                        <strong>M{quake.magnitude.toFixed(1)}</strong> {quake.place}
                      </span>
                      <span className="shrink-0 text-stone-600">{shortDate(new Date(quake.time).toISOString())}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <p className="text-sm text-stone-600">
            {t('Sources')}: Open-Meteo (CC BY 4.0), GloFAS, USGS. {t('Updated {n} minutes ago.', { n: Math.round(data.data_age_seconds / 60) })}
          </p>
        </div>
      )}
    </Page>
  );
}
