import { ScanSearch, Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { StrengthBadge } from '../components/MatchCard.tsx';
import { Badge, Button, buttonClass, Empty, ErrorNote, Loading, Page, Tabs, useAction } from '../components/ui.tsx';
import { api, media, useData } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { percent, timeAgo } from '../lib/format.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Case, FaceHit } from '../lib/types.ts';

type Filter = 'review' | 'missing' | 'found' | 'all';

const STATUS = { open: 'info', located: 'good', closed: 'neutral' } as const;

export default function LostFound() {
  const { t } = useI18n();
  const staff = useAuth().user?.role === 'admin';
  const [filter, setFilter] = useState<Filter>('review');
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const { data, error } = useData<Case[]>(`/cases${q ? `?q=${encodeURIComponent(q)}` : ''}`, 'case alert');

  const waiting = data?.filter((c) => c.status === 'open' && c.under_review > 0) ?? [];
  const shown = !staff || filter === 'all' ? data : filter === 'review' ? waiting : data?.filter((c) => c.kind === filter && c.status === 'open');

  return (
    <Page
      title={t('Lost and found')}
      intro={t(
        staff
          ? 'Check every match yourself before you confirm it. The score is a hint, not proof.'
          : 'Staff compare your photo with found people and camera pictures. You get an alert once they confirm a match.',
      )}
      actions={
        <>
          <Link to="/lost-found/report?kind=missing" className={buttonClass()}>
            {t('Report a missing person')}
          </Link>
          <Link to="/lost-found/report?kind=found" className={buttonClass('plain')}>
            {t('I found someone')}
          </Link>
        </>
      }
    >
      {staff && (
        <>
          <PhotoSearch />
          <label className="relative mb-4 block">
            <span className="sr-only">{t('Search reports')}</span>
            <Search className="absolute top-3 left-3 size-5 text-stone-500" aria-hidden />
            <input
              type="search"
              className="field pl-10"
              placeholder={t('Search by name, clothing or place')}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <Tabs<Filter>
            value={filter}
            onChange={setFilter}
            items={[
              ['review', `${t('To review')} (${waiting.length})`],
              ['missing', t('Missing')],
              ['found', t('Found')],
              ['all', t('All')],
            ]}
          />
        </>
      )}
      <ErrorNote message={error} />
      {!data && !error && <Loading />}
      {shown?.length === 0 && (
        <Empty>{t(staff ? (filter === 'review' ? 'Nothing to review.' : 'No reports here.') : 'You have not made a report yet.')}</Empty>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown?.map((item) => (
          <li key={item.id}>
            <Link to={`/lost-found/${item.id}`} className="card flex gap-4 hover:border-saffron-500">
              <CasePhoto item={item} />
              <span className="min-w-0">
                <span className="notranslate block truncate font-semibold text-stone-900">
                  {item.name || t('Name unknown')}
                  {item.age !== null && `, ${item.age}`}
                </span>
                <span className="block text-sm text-stone-600">
                  {t(item.kind === 'missing' ? 'Missing' : 'Found')}, {timeAgo(item.created_at)}
                </span>
                <span className="mt-2 flex flex-wrap gap-1">
                  <Badge tone={STATUS[item.status]}>{t(item.status)}</Badge>
                  {item.status === 'open' && item.under_review > 0 && (
                    <Badge tone="warning">{t('{n} to check', { n: item.under_review })}</Badge>
                  )}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}

function CasePhoto({ item }: { item: Case }) {
  const { t } = useI18n();
  return item.photos[0] ? (
    <img src={media(item.photos[0].file)} alt="" className="size-20 shrink-0 rounded-xl object-cover" />
  ) : (
    <span className="grid size-20 shrink-0 place-items-center rounded-xl bg-stone-100 text-center text-xs text-stone-600">{t('No photo')}</span>
  );
}

function PhotoSearch() {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const [hits, setHits] = useState<FaceHit[] | null>(null);
  const search = (file: File) =>
    run(async () => {
      setHits(null);
      const form = new FormData();
      form.append('photo', file);
      setHits(await api<FaceHit[]>('/faces/search', { form }));
    });
  return (
    <section className="card mb-6" aria-labelledby="photo-search">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 id="photo-search" className="text-base">
            {t('Search by photo')}
          </h2>
          <p className="text-sm text-stone-600">{t('Compares one face with every open report and recent footage. The photo is not saved.')}</p>
        </div>
        <label className={`${buttonClass('plain')} relative focus-within:outline-2`}>
          <ScanSearch className="size-4" aria-hidden /> {t(busy ? 'Searching' : 'Choose a photo')}
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            className="absolute inset-0 opacity-0"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void search(file);
            }}
          />
        </label>
      </div>
      {error && (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      )}
      {hits && (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium">{t(hits.length ? 'Best first' : 'No similar face found.')}</p>
            <Button look="quiet" onClick={() => setHits(null)}>
              {t('Clear')}
            </Button>
          </div>
          <ul className="flex gap-3 overflow-x-auto pb-2">
            {hits.map((hit, i) => (
              <li key={i} className="w-32 shrink-0 text-sm">
                <img src={media(hit.file)} alt="" className="h-32 w-32 rounded-xl object-cover" />
                <StrengthBadge strength={hit.strength} /> {percent(hit.score)}
                {hit.case_id ? (
                  <Link to={`/lost-found/${hit.case_id}`} className="notranslate block truncate font-semibold text-saffron-800 underline">
                    {hit.label}
                  </Link>
                ) : (
                  <span className="notranslate block truncate">{hit.label}</span>
                )}
                <span className="text-stone-600">{timeAgo(hit.seen_at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
