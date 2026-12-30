import { Link } from 'react-router';
import { api, media } from '../lib/api.ts';
import { clock, dateTime, percent } from '../lib/format.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Case, Match } from '../lib/types.ts';
import { Badge, Button, ErrorNote, useAction } from './ui.tsx';

export function StrengthBadge({ strength }: { strength: Match['strength'] }) {
  const { t } = useI18n();
  const text = { strong: 'Strong', possible: 'Possible', details: 'Details only' }[strength];
  return <Badge tone={strength === 'strong' ? 'good' : 'warning'}>{t(text)}</Badge>;
}

/** The reported photo next to the possible match, so that a person can compare them. */
export function MatchCard({ item, match, staff, onChange }: {
  item: Case;
  match: Match;
  staff: boolean;
  onChange: (updated: Case) => void;
}) {
  const { t } = useI18n();
  const { busy, error, run } = useAction();
  const decide = (decision: 'confirmed' | 'rejected') =>
    run(async () => onChange(await api<Case>(`/matches/${match.id}/decision`, { json: { decision } })));

  return (
    <li className="card">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <StrengthBadge strength={match.strength} />
        <span className="text-sm text-stone-700">
          {t('Score')} {percent(match.score)}
        </span>
        {match.decision !== 'pending' && (
          <Badge tone={match.decision === 'confirmed' ? 'good' : 'neutral'}>{t(match.decision)}</Badge>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          [item.photos[0]?.file, t('Reported')],
          [match.file, t('Possible match')],
        ].map(([file, label]) => (
          <figure key={label}>
            {file ? (
              <img src={media(file)} alt={label} className="aspect-square w-full rounded-xl object-cover" />
            ) : (
              <div className="grid aspect-square place-items-center rounded-xl bg-stone-100 text-sm text-stone-600">{t('No photo')}</div>
            )}
            <figcaption className="mt-1 text-xs text-stone-600">{label}</figcaption>
          </figure>
        ))}
      </div>
      <dl className="notranslate mt-3 space-y-1 text-sm">
        <Row name={t('Where')}>
          {match.zone_name ?? match.source}
          {match.first_second !== null && match.zone_name && ` (${match.source})`}
        </Row>
        <Row name={t('When')}>
          {dateTime(match.seen_at)}
          {!!match.last_second && `, ${t('video time')} ${clock(match.first_second ?? 0)} - ${clock(match.last_second)}`}
        </Row>
      </dl>
      {staff && match.other_case_id && (
        <Link to={`/lost-found/${match.other_case_id}`} className="mt-2 inline-block text-sm font-semibold text-saffron-800 underline">
          {t('Open the other report')}
        </Link>
      )}
      {staff && match.decision === 'pending' && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button busy={busy} onClick={() => decide('confirmed')}>
            {t('Same person')}
          </Button>
          <Button busy={busy} look="plain" onClick={() => decide('rejected')}>
            {t('Not the same')}
          </Button>
        </div>
      )}
      {staff && match.decision === 'confirmed' && (
        <Button busy={busy} look="quiet" className="mt-3" onClick={() => decide('rejected')}>
          {t('Undo confirmation')}
        </Button>
      )}
      <ErrorNote message={error} />
    </li>
  );
}

export function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-stone-600">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
