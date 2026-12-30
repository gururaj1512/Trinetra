import { Copy, Phone } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MapView, type MapMarker } from '../components/MapView.tsx';
import { Badge, Button, buttonClass, Empty, ErrorNote, Field, Loading, Note, Page, useAction } from '../components/ui.tsx';
import { api, useData } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { timeAgo } from '../lib/format.ts';
import { formatDistance } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import { usePlaces } from '../lib/places.ts';
import { useSharing } from '../lib/sharing.tsx';
import type { Group } from '../lib/types.ts';

export default function Family() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { event } = usePlaces();
  const sharing = useSharing();
  const { data: groups, error, reload } = useData<Group[]>('/family', 'family');
  const { busy, error: actionError, run } = useAction();

  const markers = useMemo(() => {
    const seen = new Map<number, MapMarker>();
    for (const member of groups?.flatMap((g) => g.members) ?? [])
      if (member.lat !== null && member.lon !== null)
        seen.set(member.user_id, {
          id: String(member.user_id),
          lat: member.lat,
          lon: member.lon,
          label: member.user_id === user?.id ? t('You') : member.name,
          colour: member.user_id === user?.id ? 'me' : member.fresh ? 'good' : 'neutral',
          named: true,
        });
    return [...seen.values()];
  }, [groups, user?.id, t]);
  const centre = markers.find((m) => m.id === String(user?.id)) ?? markers[0] ?? event;

  const act = (work: () => Promise<unknown>) =>
    run(async () => {
      await work();
      reload();
    });

  return (
    <Page title={t('Family')} intro={t('Everyone in a group sees where the others are, only while they share their location.')}>
      <section className="card mb-6 flex flex-wrap items-center gap-4">
        <div className="mr-auto max-w-xl">
          <h2 className="text-base">{t(sharing.family ? 'You are sharing your location' : 'You are not sharing your location')}</h2>
          <p className="text-sm text-stone-600">
            {t(
              sharing.family
                ? 'Keep this app open. Your browser stops sending your location when the app is closed.'
                : 'Your group cannot see you and gets no distance alerts about you.',
            )}
          </p>
        </div>
        <Button look={sharing.family ? 'plain' : 'primary'} busy={busy} onClick={() => run(() => sharing.shareWithFamily(!sharing.family))}>
          {t(sharing.family ? 'Stop sharing' : 'Share my location')}
        </Button>
        <div className="w-full empty:hidden">
          <ErrorNote message={sharing.error && t(sharing.error)} />
        </div>
      </section>
      <ErrorNote message={error ?? actionError} />
      {!groups && !error && <Loading />}
      {markers.length > 0 && (
        <div className="mb-6">
          <MapView label={t('Family map')} centre={centre} zoom={14} markers={markers} fit className="h-80" />
        </div>
      )}
      {groups?.length === 0 && <Empty>{t('Make a group and share its code, or join one with a code.')}</Empty>}
      <div className="grid gap-4 md:grid-cols-2">
        {groups?.map((group) => (
          <GroupCard key={group.id} group={group} me={user!.id} onAct={act} />
        ))}
        <form
          className="card space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = Object.fromEntries(new FormData(form));
            void act(() => api('/family', { json: { ...data, alert_distance_m: Number(data.alert_distance_m) } })).then(() => form.reset());
          }}
        >
          <h2 className="text-lg">{t('Make a group')}</h2>
          <Field label={t('Group name')}>
            <input name="name" required maxLength={60} className="field" />
          </Field>
          <Field label={t('Alert when someone is farther than')}>
            <select name="alert_distance_m" defaultValue="500" className="field">
              {[200, 500, 1000, 2000].map((m) => (
                <option key={m} value={m}>
                  {formatDistance(m)}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" busy={busy}>
            {t('Make a group')}
          </Button>
        </form>
        <form
          className="card h-fit space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            void act(() => api('/family/join', { json: Object.fromEntries(new FormData(form)) })).then(() => form.reset());
          }}
        >
          <h2 className="text-lg">{t('Join with a code')}</h2>
          <Field label={t('8-letter code')}>
            <input name="code" required minLength={8} maxLength={8} autoCapitalize="characters" autoComplete="off" className="field font-mono tracking-widest uppercase" />
          </Field>
          <Button type="submit" busy={busy}>
            {t('Join')}
          </Button>
        </form>
      </div>
    </Page>
  );
}

function GroupCard({ group, me, onAct }: { group: Group; me: number; onAct: (work: () => Promise<unknown>) => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [sure, setSure] = useState(false);
  const alone = group.members.length === 1;
  return (
    <section className="card">
      <div className="flex items-start justify-between gap-2">
        <h2 className="notranslate text-lg">{group.name}</h2>
        <button
          type="button"
          className="notranslate flex items-center gap-2 rounded-lg bg-saffron-50 px-3 py-2 font-mono text-sm font-semibold tracking-widest text-saffron-900"
          aria-label={`${t('Copy code')} ${group.code}`}
          onClick={() => navigator.clipboard.writeText(group.code).then(() => setCopied(true))}
        >
          {copied ? t('Copied') : group.code} <Copy className="size-4" aria-hidden />
        </button>
      </div>
      <p className="mb-3 text-sm text-stone-600">{t('Alert beyond {distance}', { distance: formatDistance(group.alert_distance_m) })}</p>
      {alone && <Note>{t('Share the code so that your family can join.')}</Note>}
      <ul className="divide-y divide-stone-100">
        {group.members.map((member) => (
          <li key={member.user_id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
            <div className="mr-auto min-w-36">
              <p className="notranslate font-semibold">{member.user_id === me ? t('You') : member.name}</p>
              <p className="text-stone-600">
                {member.updated_at === null
                  ? t('Location unknown')
                  : `${member.distance_m !== null ? `${t('{distance} away', { distance: formatDistance(member.distance_m) })}, ` : ''}${timeAgo(member.updated_at)}`}
              </p>
            </div>
            {member.distance_m !== null && member.fresh && member.distance_m > group.alert_distance_m && (
              <Badge tone="warning">{t('Far away')}</Badge>
            )}
            {member.user_id !== me && member.phone && (
              <a href={`tel:${member.phone}`} className={buttonClass('plain')} aria-label={`${t('Call')} ${member.name}`}>
                <Phone className="size-4" aria-hidden />
              </a>
            )}
            {group.is_owner && member.user_id !== me && (
              <Button look="quiet" onClick={() => onAct(() => api(`/family/${group.id}/members/${member.user_id}`, { method: 'DELETE' }))}>
                {t('Remove')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button
        look={sure ? 'danger' : 'quiet'}
        className="mt-2"
        onClick={() => (sure ? onAct(() => api(`/family/${group.id}/members/${me}`, { method: 'DELETE' })) : setSure(true))}
      >
        {t(sure ? (group.is_owner ? 'Yes, end it for everyone' : 'Yes, leave') : group.is_owner ? 'End this group' : 'Leave this group')}
      </Button>
    </section>
  );
}
