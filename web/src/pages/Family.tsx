import { Copy, LogOut, MapPin, Phone } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Map, { Pin, type Point } from '../components/Map';
import { Card, Field, Loading, Notice, Page } from '../components/ui';
import { api } from '../lib/api';
import { distance, timeAgo } from '../lib/format';
import { useAction, useApi, useEvent, useStored, useWatchPosition, type Position } from '../lib/hooks';

interface Member {
  id: number; name: string; phone: string | null; lat: number | null; lon: number | null; located_at: string | null;
  is_me: boolean; fresh: boolean; distance_m: number | null; separated: boolean;
}
interface Group { name: string; code: string; alert_distance_m: number; members: Member[] }

export default function Family() {
  const [token, setToken] = useStored<string | null>('family-token', null);
  return (
    <Page title="Family tracking" lead="Only people in your group can see each other. Locations are removed after 24 hours, or as soon as you stop sharing.">
      {token ? <GroupView token={token} leave={() => setToken(null)} /> : <Start onJoin={setToken} />}
    </Page>
  );
}

function Start({ onJoin }: { onJoin: (token: string) => void }) {
  const [form, setForm] = useState({ member_name: '', phone: '', family_name: '', alert_distance_m: '500', code: '' });
  const { busy, error, run } = useAction();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const me = { member_name: form.member_name, phone: form.phone || null };
  const send = (path: string, json: unknown) => (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onJoin((await api<{ token: string }>(path, { json })).token));
  };
  const about = <>
    <Field label="Your name"><input className="field" required maxLength={60} value={form.member_name} onChange={set('member_name')} /></Field>
    <Field label="Your phone (optional)" hint="Shown to your group only."><input className="field" type="tel" maxLength={25} value={form.phone} onChange={set('phone')} /></Field>
  </>;
  return (
    <>
      {error && <div className="mb-4"><Notice kind="error">{error}</Notice></div>}
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Start a group"><form className="space-y-4" onSubmit={send('/family', { ...me, family_name: form.family_name, alert_distance_m: Number(form.alert_distance_m) })}>
          <Field label="Group name"><input className="field" required maxLength={60} value={form.family_name} onChange={set('family_name')} /></Field>{about}
          <Field label="Warn when someone is farther than">
            <select className="field" value={form.alert_distance_m} onChange={set('alert_distance_m')}>{[200, 500, 1000, 2000].map((m) => <option key={m} value={m}>{distance(m)}</option>)}</select></Field>
          <button className="btn btn-primary w-full" disabled={busy}>Create group</button></form></Card>
        <Card title="Join a group"><form className="space-y-4" onSubmit={send(`/family/${encodeURIComponent(form.code.trim())}/join`, me)}>
          <Field label="Group code" hint="Ask the person who started the group."><input className="field uppercase" required placeholder="FAM-…" value={form.code} onChange={set('code')} /></Field>{about}
          <button className="btn btn-primary w-full" disabled={busy}>Join group</button></form></Card>
      </div>
    </>
  );
}

function GroupView({ token, leave }: { token: string; leave: () => void }) {
  const headers = { 'X-Member-Token': token };
  const event = useEvent();
  const { data, error, reload } = useApi<Group>('/family', 15_000, headers);
  const [sharing, setSharing] = useStored('family-sharing', false);
  const [copied, setCopied] = useState(false);
  const action = useAction();
  const move = useCallback((p: Position) => {
    void api('/family/location', { method: 'PUT', json: { lat: p.lat, lon: p.lon, accuracy_m: p.accuracy }, headers: { 'X-Member-Token': token } }).then(reload, () => {});
  }, [token, reload]);
  const positionError = useWatchPosition(sharing, move);

  const away = data?.members.filter((m) => m.separated) ?? [];
  const names = away.map((m) => m.name).join(', ');
  const told = useRef('');
  useEffect(() => {
    if (names && names !== told.current && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification('Family member far away', { body: names }); } catch { /* Android needs a service worker */ }
    }
    told.current = names;
  }, [names]);

  if (!data) {
    return error ? <div className="space-y-3"><Notice kind="error">{error}</Notice><button type="button" className="btn btn-secondary" onClick={leave}>Forget this group</button></div> : <Loading />;
  }
  const toggle = () => {
    if (sharing) void action.run(async () => { await api('/family/location', { method: 'DELETE', headers }); setSharing(false); reload(); });
    else {
      setSharing(true);
      if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
    }
  };
  const placed = data.members.filter((m) => m.lat !== null);
  const at = (m: Member): Point => [m.lat!, m.lon!];
  return (
    <div className="space-y-4">
      {away.length > 0 && <Notice kind="warning"><b>{names}</b> {away.length === 1 ? 'is' : 'are'} more than {distance(data.alert_distance_m)} from you.</Notice>}
      {(positionError ?? action.error ?? error) && <Notice kind="error">{positionError ?? action.error ?? error}</Notice>}
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <Card title={<span className="notranslate">{data.name}</span>}>
          <p className="text-sm text-stone-600">Group code</p>
          <button type="button" className="notranslate mb-4 flex items-center gap-2 font-mono text-lg font-semibold"
            onClick={() => void navigator.clipboard?.writeText(data.code).then(() => setCopied(true))}>{data.code} <Copy size={16} aria-label="Copy" /> {copied && <span className="font-sans text-xs font-normal">Copied</span>}</button>
          <button type="button" className={`btn w-full ${sharing ? 'btn-secondary' : 'btn-primary'}`} onClick={toggle} disabled={action.busy}>
            <MapPin size={16} aria-hidden /> {sharing ? 'Stop sharing my location' : 'Share my location'}</button>
          <p className="mt-2 text-xs text-stone-600">Sharing works while this page is open. Phones pause it when the screen is locked.</p>
          <ul className="mt-4 divide-y divide-stone-100">{data.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-3 text-sm">
              <span className="flex-1"><b className="notranslate">{m.name}</b>{m.is_me && ' (you)'}
                <span className="block text-stone-600">{m.lat === null ? 'Not sharing' : `Seen ${timeAgo(m.located_at)}${m.distance_m !== null ? ` · ${distance(m.distance_m)} away` : ''}`}</span></span>
              {m.phone && !m.is_me && <a href={`tel:${m.phone}`} className="btn btn-secondary px-3" aria-label={`Call ${m.name}`}><Phone size={16} /></a>}
            </li>))}</ul>
          <button type="button" className="btn btn-secondary mt-2 w-full" disabled={action.busy}
            onClick={() => confirm('Leave this group? You will need the code to join again.') && void action.run(async () => { await api('/family/membership', { method: 'DELETE', headers }); setSharing(false); leave(); })}>
            <LogOut size={16} aria-hidden /> Leave group</button>
        </Card>
        <Map center={[event.lat, event.lon]} fit={placed.map(at)} className="h-[60dvh] min-h-96">
          {placed.map((m) => <Pin key={m.id} at={at(m)} text={m.name[0].toUpperCase()} color={m.is_me ? '#1d4ed8' : m.separated ? '#dc3c3d' : m.fresh ? '#15803d' : '#78716c'}>
            <b>{m.name}</b><br />Seen {timeAgo(m.located_at)}</Pin>)}
        </Map>
      </div>
    </div>
  );
}
