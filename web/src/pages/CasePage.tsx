import { ImagePlus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { MatchCard, Row } from '../components/MatchCard.tsx';
import { Badge, Button, buttonClass, Empty, ErrorNote, Field, Loading, Note, Page, useAction } from '../components/ui.tsx';
import { api, media, useData } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { dateTime } from '../lib/format.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Case } from '../lib/types.ts';

export default function CasePage() {
  const { id } = useParams();
  const { t } = useI18n();
  const navigate = useNavigate();
  const staff = useAuth().user?.role === 'admin';
  const { data: item, error, reload } = useData<Case>(`/cases/${id}`, 'case');
  const { busy, error: actionError, run } = useAction();
  const [sure, setSure] = useState(false);

  if (!item) return <Page title={t('Report')}>{error ? <ErrorNote message={error} /> : <Loading />}</Page>;

  const change = (json: Partial<Case>) =>
    run(async () => {
      await api(`/cases/${item.id}`, { method: 'PATCH', json });
      reload();
    });
  const addPhoto = (file: File) =>
    run(async () => {
      const form = new FormData();
      form.append('photos', file);
      await api(`/cases/${item.id}/photos`, { form });
      reload();
    });
  const remove = () =>
    run(async () => {
      await api(`/cases/${item.id}`, { method: 'DELETE' });
      navigate('/lost-found', { replace: true });
    });

  const located = item.matches.find((m) => m.decision === 'confirmed');
  return (
    <Page
      title={item.name || t(item.kind === 'missing' ? 'Missing person' : 'Found person')}
      intro={`${t(item.kind === 'missing' ? 'Missing' : 'Found')}, ${t('reported')} ${dateTime(item.created_at)}`}
      actions={<Badge tone={item.status === 'located' ? 'good' : 'info'}>{t(item.status)}</Badge>}
    >
      <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
        <section className="card h-fit space-y-4" aria-label={t('Details')}>
          {item.photos.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto">
              {item.photos.map((photo) => (
                <img key={photo.id} src={media(photo.file)} alt={t('Reported photo')} className="h-40 w-40 rounded-xl object-cover" />
              ))}
            </div>
          ) : (
            <Note tone="warning">{t('Without a photo only the written details can be compared.')}</Note>
          )}
          {item.photos.length < 5 && item.status === 'open' && (
            <label className={`${buttonClass('plain')} relative w-full`}>
              <ImagePlus className="size-4" aria-hidden /> {t('Add a photo')}
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                className="absolute inset-0 opacity-0"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void addPhoto(file);
                }}
              />
            </label>
          )}
          <dl className="space-y-1 text-sm">
            {item.age !== null && <Row name={t('Age')}>{item.age}</Row>}
            {item.gender && <Row name={t('Gender')}>{t(item.gender)}</Row>}
            <div className="notranslate space-y-1">
              {item.clothing && <Row name={t('Clothing')}>{item.clothing}</Row>}
              {item.description && <Row name={t('Notes')}>{item.description}</Row>}
              {item.place && <Row name={t('Place')}>{item.place}</Row>}
              {item.seen_at && <Row name={t('Seen')}>{dateTime(item.seen_at)}</Row>}
              {item.contact_phone && (
                <Row name={t('Phone')}>
                  <a className="font-semibold text-saffron-800 underline" href={`tel:${item.contact_phone}`}>
                    {item.contact_phone}
                  </a>
                </Row>
              )}
            </div>
          </dl>
          {staff && (
            <form
              key={item.staff_notes}
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void change({ staff_notes: String(new FormData(event.currentTarget).get('notes')) });
              }}
            >
              <Field label={t('Staff notes (the reporter cannot see these)')}>
                <textarea name="notes" className="field" rows={3} maxLength={2000} defaultValue={item.staff_notes} />
              </Field>
              <Button type="submit" look="plain" busy={busy}>
                {t('Save notes')}
              </Button>
            </form>
          )}
          <div className="flex flex-wrap gap-2 border-t border-stone-200 pt-4">
            {item.status === 'closed' ? (
              <Button look="plain" busy={busy} onClick={() => change({ status: 'open' })}>
                {t('Open again')}
              </Button>
            ) : (
              <Button look="plain" busy={busy} onClick={() => change({ status: 'closed' })}>
                {t('Close report')}
              </Button>
            )}
            {sure ? (
              <Button look="danger" busy={busy} onClick={remove}>
                {t('Yes, delete everything')}
              </Button>
            ) : (
              <Button look="quiet" onClick={() => setSure(true)}>
                <Trash2 className="size-4" aria-hidden /> {t('Delete')}
              </Button>
            )}
          </div>
          <ErrorNote message={actionError} />
        </section>

        <section aria-labelledby="matches">
          <h2 id="matches" className="mb-3 text-xl">
            {t('Matches')}
          </h2>
          {!staff && located && (
            <div className="mb-4">
              <Note tone="good">{t('Staff confirmed this match. Please go to the nearest help desk or call the number in your alert.')}</Note>
            </div>
          )}
          {!staff && item.status === 'open' && (
            <Note>
              {item.under_review > 0
                ? t('Staff are checking {n} possible matches. You will get an alert.', { n: item.under_review })
                : t('No match yet. New reports and camera pictures are compared automatically.')}
            </Note>
          )}
          {staff && item.matches.length === 0 && (
            <Empty>{t('No match yet. New reports and camera pictures are compared automatically.')}</Empty>
          )}
          <ul className="grid gap-4 sm:grid-cols-2">
            {item.matches.map((match) => (
              <MatchCard key={match.id} item={item} match={match} staff={staff} onChange={reload} />
            ))}
          </ul>
        </section>
      </div>
    </Page>
  );
}
