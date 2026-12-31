import { Copy, LogOut, MapPin, Phone, UserPlus, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Map, { Pin, type Point } from '../components/map/Map';
import { Avatar, Badge, Button, Card, Field, Input, Loading, Notice, Page, Select, useFeedback } from '../components/ui';
import { api, type MySpace } from '../lib/api';
import { distance, timeAgo } from '../lib/format';
import { useAction, useApi, useEvent, useStored, useWatchPosition, type Position } from '../lib/hooks';
import { useSession } from '../lib/session';

interface Member {
  id: number; name: string; phone: string | null; lat: number | null; lon: number | null; located_at: string | null;
  is_me: boolean; fresh: boolean; distance_m: number | null; separated: boolean;
}
interface Group { name: string; code: string; alert_distance_m: number; members: Member[] }

export default function Family() {
  const { user, ready } = useSession();
  const [token, setToken] = useStored<string | null>('family-token', null);
  const mine = useApi<MySpace>(user ? '/me' : null);
  const inGroup = Boolean(token) || Boolean(mine.data?.family);
  const loading = !ready || (user !== null && mine.loading);
  return (
    <Page title="Family tracking" lead="Only people in your group can see each other. Locations are removed after 24 hours, or as soon as you stop sharing.">
      {loading ? <Loading /> : inGroup ? <GroupView token={token} leave={() => { setToken(null); mine.reload(); }} />
        : <Start onJoin={(next) => { if (user) mine.reload(); else setToken(next); }} />}
    </Page>
  );
}

function Start({ onJoin }: { onJoin: (token: string) => void }) {
  const { user } = useSession();
  const [form, setForm] = useState({ member_name: user?.name ?? '', phone: user?.phone ?? '', family_name: '', alert_distance_m: '500', code: '' });
  const { busy, error, run } = useAction();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const me = { member_name: form.member_name, phone: form.phone || null };
  const send = (path: string, json: unknown) => (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onJoin((await api<{ token: string }>(path, { json })).token));
  };
  const about = <>
    <Field label="Your name"><Input required maxLength={60} value={form.member_name} onChange={set('member_name')} /></Field>
    <Field label="Your phone (optional)" hint="Shown to your group only."><Input type="tel" maxLength={25} value={form.phone} onChange={set('phone')} /></Field>
  </>;
  return (
    <>
      {error && <div className="mb-4"><Notice kind="error">{error}</Notice></div>}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card title="Start a group" icon={Users}><form className="space-y-4" onSubmit={send('/family', { ...me, family_name: form.family_name, alert_distance_m: Number(form.alert_distance_m) })}>
          <Field label="Group name"><Input required maxLength={60} value={form.family_name} onChange={set('family_name')} /></Field>{about}
          <Field label="Warn when someone is farther than">
            <Select value={form.alert_distance_m} onChange={set('alert_distance_m')} options={[200, 500, 1000, 2000].map((m) => [String(m), distance(m)] as const)} /></Field>
          <Button type="submit" className="w-full" busy={busy}>Create group</Button></form></Card>
        <Card title="Join a group" icon={UserPlus}><form className="space-y-4" onSubmit={send(`/family/${encodeURIComponent(form.code.trim())}/join`, me)}>
          <Field label="Group code" hint="Ask the person who started the group."><Input className="uppercase" required placeholder="FAM-…" value={form.code} onChange={set('code')} /></Field>{about}
          <Button type="submit" className="w-full" busy={busy}>Join group</Button></form></Card>
      </div>
    </>
  );
}

function GroupView({ token, leave }: { token: string | null; leave: () => void }) {
  const headers: Record<string, string> = token ? { 'X-Member-Token': token } : {};
  const { toast, confirm } = useFeedback();
  const event = useEvent();
  const { data, error, reload } = useApi<Group>('/family', 15_000, headers);
  const [sharing, setSharing] = useStored('family-sharing', false);
  const action = useAction();
  const move = useCallback((p: Position) => {
    void api('/family/location', { method: 'PUT', json: { lat: p.lat, lon: p.lon, accuracy_m: p.accuracy }, headers: token ? { 'X-Member-Token': token } : {} }).then(reload, () => {});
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
    return error ? <div className="space-y-3"><Notice kind="error">{error}</Notice><Button variant="secondary" onClick={leave}>Forget this group</Button></div> : <Loading />;
  }
  const toggle = () => {
    if (sharing) void action.run(async () => { await api('/family/location', { method: 'DELETE', headers }); setSharing(false); reload(); });
    else {
      setSharing(true);
      if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
    }
  };
  const quit = async () => {
    if (!await confirm({ title: 'Leave this group?', text: 'Your location is removed. You need the code to join again.', action: 'Leave group', danger: true })) return;
    await action.run(async () => { await api('/family/membership', { method: 'DELETE', headers }); setSharing(false); leave(); });
  };
  const placed = data.members.filter((m) => m.lat !== null);
  const at = (m: Member): Point => [m.lat!, m.lon!];
  return (
    <div className="space-y-4">
      {away.length > 0 && <Notice kind="warning"><b>{names}</b> {away.length === 1 ? 'is' : 'are'} more than {distance(data.alert_distance_m)} from you.</Notice>}
      {(positionError ?? action.error ?? error) && <Notice kind="error">{positionError ?? action.error ?? error}</Notice>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_1fr]">
        <Card title={<span className="notranslate">{data.name}</span>}>
          <p className="text-sm text-muted">Group code</p>
          <button type="button" className="notranslate mb-4 flex items-center gap-2 font-mono text-xl font-semibold"
            onClick={() => void navigator.clipboard?.writeText(data.code).then(() => toast('Code copied'))}>{data.code} <Copy size={16} aria-label="Copy" /></button>
          <Button className="w-full" size="lg" variant={sharing ? 'secondary' : 'primary'} onClick={toggle} disabled={action.busy}>
            <MapPin size={16} aria-hidden /> {sharing ? 'Stop sharing my location' : 'Share my location'}</Button>
          <p className="mt-2 text-xs text-muted">Sharing works while this page is open. Phones pause it when the screen is locked.</p>
          <ul className="mt-4 divide-y divide-line">{data.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-3 text-sm">
              <Avatar name={m.name} /><span className="flex-1"><b className="notranslate font-semibold">{m.name}</b>{m.is_me && ' (you)'} {m.separated && <Badge tone="danger">Far away</Badge>}
                <span className="block text-muted">{m.lat === null ? 'Not sharing' : `Seen ${timeAgo(m.located_at)}${m.distance_m !== null ? ` · ${distance(m.distance_m)} away` : ''}`}</span></span>
              {m.phone && !m.is_me && <Button asChild variant="soft" size="icon"><a href={`tel:${m.phone}`} aria-label={`Call ${m.name}`}><Phone size={16} /></a></Button>}
            </li>))}</ul>
          <Button variant="ghost" className="mt-2 w-full" disabled={action.busy} onClick={() => void quit()}><LogOut size={16} aria-hidden /> Leave group</Button>
        </Card>
        <Map center={[event.lat, event.lon]} fit={placed.map(at)} className="h-[60dvh] min-h-96">
          {placed.map((m) => <Pin key={m.id} at={at(m)} text={m.name[0].toUpperCase()} color={m.is_me ? '#0b5a73' : m.separated ? '#dc3c3d' : m.fresh ? '#15803d' : '#64748b'}>
            <b>{m.name}</b><br />Seen {timeAgo(m.located_at)}</Pin>)}
        </Map>
      </div>
    </div>
  );
}
