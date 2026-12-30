import { Link } from 'react-router';
import { api, media } from '../lib/api.ts';
import { clock, percent, timeAgo } from '../lib/format.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Analysis, CrowdResult } from '../lib/types.ts';
import { LineChart } from './LineChart.tsx';
import { Badge, Button, ErrorNote, LevelBadge, Note, useAction } from './ui.tsx';

export function AnalysisCard({ item, zone, open, onChange }: { item: Analysis; zone?: string; open: boolean; onChange: () => void }) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const running = item.status === 'queued' || item.status === 'running';
  const { crowd, weapons, faces } = item.result ?? {};
  const likely = weapons?.filter((w) => w.likely).length ?? 0;

  return (
    <details className="card" open={open || running}>
      <summary className="flex flex-wrap items-center gap-2">
        <span className="notranslate mr-auto min-w-0 truncate font-semibold">{item.filename}</span>
        {crowd && <LevelBadge level={crowd.level} />}
        {likely > 0 && <Badge tone="critical">{t('Possible weapon')}</Badge>}
        {faces && faces.matches.length > 0 && <Badge tone="warning">{t('Possible missing person')}</Badge>}
        {item.status === 'failed' && <Badge tone="critical">{t('Failed')}</Badge>}
        <span className="text-sm text-stone-600">{timeAgo(item.created_at)}</span>
      </summary>
      <div className="mt-4 space-y-6">
        {zone && (
          <p className="text-sm text-stone-600">
            {t('Zone')}: {zone}
          </p>
        )}
        {running && (
          <label className="block text-sm">
            {t(item.status === 'queued' ? 'Waiting for its turn' : 'Checking')} {item.status === 'running' && `${item.progress}%`}
            <progress className="mt-1 h-2 w-full accent-saffron-700" max={100} value={item.status === 'queued' ? undefined : item.progress} />
          </label>
        )}
        <ErrorNote message={item.error ?? ''} />
        {crowd && <Crowd crowd={crowd} />}
        {weapons && (
          <section>
            <h3 className="mb-2 text-base">{t('Guns and blades')}</h3>
            {weapons.length === 0 ? (
              <p className="text-sm text-stone-600">{t('Nothing found. The check can miss weapons.')}</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {weapons.map((w) => (
                  <li key={w.image} className="text-sm">
                    <a href={media(w.image)} target="_blank" rel="noreferrer">
                      <img src={media(w.image)} alt={`${t('possible')} ${t(w.label)}`} className="rounded-xl" loading="lazy" />
                    </a>
                    <p className="mt-1">
                      <Badge tone={w.likely ? 'critical' : 'neutral'}>{t(w.likely ? 'Check now' : 'Weak hint')}</Badge> {t(w.label)}, {t('Score')}{' '}
                      {percent(w.score)}
                      {item.result?.kind === 'video' && `, ${clock(w.first_second)} - ${clock(w.last_second)}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {faces && (
          <section className="text-sm">
            <h3 className="mb-2 text-base">{t('Faces')}</h3>
            <p>{t('Faces compared with open reports: {n}', { n: faces.people })}</p>
            <ul className="mt-2 flex flex-wrap gap-3">
              {faces.matches.map((hit) => (
                <li key={hit.case_id}>
                  <Link to={`/lost-found/${hit.case_id}`} className="block w-28 font-semibold text-saffron-800 underline">
                    <img src={media(hit.file)} alt="" className="size-28 rounded-xl object-cover" />
                    <span className="notranslate">{hit.name || `${t('Report')} ${hit.case_id}`}</span> {percent(hit.score)}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <ErrorNote message={error} />
        {!running && (
          <Button
            look="quiet"
            busy={busy}
            onClick={() =>
              run(async () => {
                await api(`/analyses/${item.id}`, { method: 'DELETE' });
                onChange();
              })
            }
          >
            {t('Delete this result')}
          </Button>
        )}
      </div>
    </details>
  );
}

function Crowd({ crowd }: { crowd: CrowdResult }) {
  const { t } = useI18n();
  const facts: [string, string][] = [
    ['Typical count', `${crowd.typical}`],
    ['Highest count', `${crowd.peak}`],
    ['People per m²', crowd.density === null ? t('area not set') : `${crowd.density}`],
    ['Staff to plan for', t('Officers: {a}, medics: {b}', { a: crowd.staffing.officers, b: crowd.staffing.medics })],
  ];
  return (
    <section className="space-y-4">
      <h3 className="text-base">{t('Crowd')}</h3>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-stone-600">{t(name)}</dt>
            <dd className="font-display text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-stone-600">
        {t(
          crowd.basis === 'density'
            ? 'The level comes from people per square metre.'
            : 'The level comes from how much of the picture is covered by people. Set the visible area of the zone for a better level.',
        )}{' '}
        {t('Staffing is a fixed planning rule')}: {crowd.staffing.rule}.
      </p>
      {crowd.movement && (
        <Note tone={crowd.movement.opposing ? 'warning' : 'neutral'}>
          {t('Most movement in the picture goes {direction}, {n}% goes against it.', {
            direction: t(`to:${crowd.movement.direction}`),
            n: crowd.movement.against_percent,
          })}{' '}
          {crowd.movement.opposing && t('People moving against each other raise the risk of crushing.')}
        </Note>
      )}
      {crowd.series.length > 1 && (
        <LineChart title={t('People in view')} unit={t('people')} points={crowd.series.map((s) => ({ label: clock(s.second), value: s.people }))} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          [crowd.people_image, 'Counted people at the busiest moment'],
          [crowd.heatmap_image, 'Where people stand (brighter is busier)'],
        ].map(([file, label]) => (
          <figure key={label}>
            <a href={media(file)} target="_blank" rel="noreferrer">
              <img src={media(file)} alt={t(label)} className="rounded-xl" loading="lazy" />
            </a>
            <figcaption className="mt-1 text-xs text-stone-600">{t(label)}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
