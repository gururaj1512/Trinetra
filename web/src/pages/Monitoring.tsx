import { Bell, Camera as CameraIcon, Check, Gauge, Pause, Play, Plus, Trash2, Users, Video } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Map, { Dot, LEVEL_COLORS } from '../components/map/Map';
import PlacePicker, { type Picked } from '../components/forms/PlacePicker';
import { Badge, Button, Card, Checkbox, Dialog, Empty, Field, Input, LevelBadge, Loading, Notice, Page, Select, Stat, useFeedback } from '../components/ui';
import { api, mediaUrl, type Alert, type Camera, type Check as CheckName, type Level, type Zone, type ZoneCrowd } from '../lib/api';
import { timeAgo } from '../lib/format';
import { useAction, useApi, useEvent } from '../lib/hooks';

const CHECKS: [CheckName, string][] = [['crowd', 'Crowd'], ['weapons', 'Weapons'], ['scenes', 'Fire and fighting'], ['faces', 'Missing people']];

export default function Monitoring() {
  const event = useEvent();
  const crowd = useApi<{ zones: ZoneCrowd[]; worst: Level | null }>('/crowd', 10_000);
  const alerts = useApi<Alert[]>('/alerts', 10_000);
  const cameras = useApi<Camera[]>('/cameras', 5_000);
  const zones = crowd.data?.zones ?? [];
  const people = zones.reduce((sum, z) => sum + (z.people ?? 0), 0);
  const measured = zones.filter((z) => z.level).length;
  return (
    <Page title="Control room" lead="Live crowd levels, alerts and cameras." actions={<Button asChild><Link to="/analysis"><Video size={16} aria-hidden /> Analyse footage</Link></Button>}>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Gauge} label="Highest crowd level" value={<LevelBadge level={crowd.data?.worst ?? null} />} />
        <Stat icon={Users} label="People in view of cameras" value={measured ? people.toLocaleString('en-IN') : '–'} note={`${measured} of ${zones.length} zones reporting`} />
        <Stat icon={Bell} tone={alerts.data?.some((a) => a.status === 'open') ? 'danger' : 'good'} label="Open alerts" value={alerts.data?.filter((a) => a.status === 'open').length ?? '–'} />
        <Stat icon={CameraIcon} label="Cameras live" value={cameras.data ? `${cameras.data.filter((c) => c.status === 'live' && c.enabled).length} of ${cameras.data.length}` : '–'} /></div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Alerts alerts={alerts} />
        <Card title="Zones"><Map center={[event.lat, event.lon]} zoom={13} className="h-72">{zones.map((z) => <Dot key={z.id} at={[z.lat, z.lon]} radius={10} color={z.level ? LEVEL_COLORS[z.level] : '#64748b'} label={z.name} />)}</Map>
          <ul className="mt-3 divide-y divide-line text-sm">{zones.map((z) => <li key={z.id} className="flex items-center gap-3 py-2"><span className="flex-1">{z.name}{z.measured_at && <span className="block text-xs text-muted">about {z.people} people, {timeAgo(z.measured_at)}</span>}</span><LevelBadge level={z.level} /></li>)}</ul>
          <ZoneEditor changed={crowd.reload} /></Card></div>
      <Cameras cameras={cameras} />
    </Page>);
}

function Alerts({ alerts }: { alerts: ReturnType<typeof useApi<Alert[]>> }) {
  const { busy, error, run } = useAction();
  const update = (alert: Alert, status: Alert['status']) => void run(async () => { await api(`/alerts/${alert.id}`, { method: 'PATCH', json: { status } }); alerts.reload(); });
  const color = { critical: 'danger', warning: 'warn', info: 'info' } as const;
  return <Card title="Alerts">{(error ?? alerts.error) && <Notice kind="error">{error ?? alerts.error}</Notice>}{alerts.loading && <Loading />}
    {alerts.data?.length === 0 && <Empty>No alerts. New ones appear here automatically.</Empty>}
    <ul className="max-h-[36rem] space-y-3 overflow-auto">{alerts.data?.map((a) => <li key={a.id} className="flex gap-3 rounded-xl border border-line p-3 text-sm">
      {a.snapshot && <a href={mediaUrl(a.snapshot)} target="_blank" rel="noreferrer"><img src={mediaUrl(a.snapshot)} alt="Frame" className="size-20 rounded object-cover" /></a>}
      <div className="min-w-0 flex-1"><p className="font-semibold">{a.title}</p><p className="flex items-center gap-2 text-muted"><Badge tone={color[a.severity]}><span className="capitalize">{a.severity}</span></Badge> {timeAgo(a.updated_at)}{a.status === 'acknowledged' && ', being handled'}</p>{a.detail && <p>{a.detail}</p>}
        <div className="mt-2 flex flex-wrap gap-3">{a.link && a.link !== '/monitoring' && <Link to={a.link} className="link">Open</Link>}
          {a.status === 'open' && <button type="button" disabled={busy} onClick={() => update(a, 'acknowledged')} className="link">I am handling this</button>}
          <button type="button" disabled={busy} onClick={() => update(a, 'resolved')} className="link flex items-center gap-1"><Check size={14} aria-hidden /> Resolve</button></div></div></li>)}</ul></Card>;
}

function ZoneEditor({ changed }: { changed: () => void }) {
  const zones = useApi<Zone[]>('/zones');
  const [place, setPlace] = useState<Picked | null>(null);
  const { busy, error, run } = useAction();
  const { confirm } = useFeedback();
  const refresh = () => { zones.reload(); changed(); };
  const remove = async (zone: Zone) => {
    if (await confirm({ title: `Delete ${zone.name}?`, text: 'Its crowd readings are deleted too.', action: 'Delete zone', danger: true }))
      await run(async () => { await api(`/zones/${zone.id}`, { method: 'DELETE' }); refresh(); });
  };
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const target = e.currentTarget, form = new FormData(target);
    if (place) void run(async () => { await api('/zones', { json: { name: form.get('name'), kind: form.get('kind'), area_m2: Number(form.get('area')) || null, lat: place.at[0], lon: place.at[1] } }); target.reset(); setPlace(null); refresh(); });
  };
  return <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Edit zones and assembly points</summary>
    {error && <Notice kind="error" className="mt-2">{error}</Notice>}
    <ul className="my-3 divide-y divide-line">{zones.data?.map((z) => <li key={z.id} className="flex items-center gap-2 py-1.5"><span className="flex-1">{z.name}</span><Badge>{z.kind === 'crowd' ? 'Crowd zone' : 'Assembly point'}</Badge>
      <button type="button" disabled={busy} aria-label={`Delete ${z.name}`} className="p-2" onClick={() => void remove(z)}><Trash2 size={16} /></button></li>)}</ul>
    <form className="space-y-3" onSubmit={add}><div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><Field label="Name"><Input name="name" required maxLength={80} /></Field>
      <Field label="Kind"><Select name="kind" options={[['crowd', 'Crowd zone'], ['assembly', 'Assembly point']]} /></Field><Field label="Area in view, m²"><Input name="area" type="number" min={1} /></Field></div>
      <PlacePicker label="Location" value={place} onChange={setPlace} /><Button type="submit" disabled={!place} busy={busy}>Add</Button></form></details>;
}

function Cameras({ cameras }: { cameras: ReturnType<typeof useApi<Camera[]>> }) {
  const [adding, setAdding] = useState(false);
  return <section className="mt-8"><div className="mb-4 flex items-center justify-between"><h2 className="text-2xl">Cameras</h2>
    <Button variant="secondary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> Add camera</Button></div>
    <Dialog open={adding} onOpenChange={setAdding} title="Add a camera" wide><AddCamera done={() => { setAdding(false); cameras.reload(); }} /></Dialog>{cameras.error && <Notice kind="error">{cameras.error}</Notice>}
    {cameras.data?.length === 0 && <Empty>No cameras yet. Add this device's camera or a network stream.</Empty>}
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">{cameras.data?.map((c) => <li key={c.id}><CameraCard camera={c} reload={cameras.reload} /></li>)}</ul></section>;
}

function AddCamera({ done }: { done: () => void }) {
  const zones = useApi<Zone[]>('/zones').data ?? [];
  const [kind, setKind] = useState('browser');
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(async () => { await api('/cameras', { json: { name: form.get('name'), kind, source: form.get('source') || null, zone_id: Number(form.get('zone')) || null, checks: form.getAll('checks') } }); done(); });
  };
  return (
    <form className="space-y-4" onSubmit={submit}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label="Name"><Input name="name" required maxLength={80} /></Field>
        <Field label="Type"><Select value={kind} onChange={(e) => setKind(e.target.value)} options={[['browser', "This device's camera"], ['stream', 'Network stream']]} /></Field></div>
      <Field label="Zone"><Select name="zone" options={[['', 'Not set'], ...zones.map((z) => [String(z.id), z.name] as const)]} /></Field>
      {kind === 'stream' && <Field label="Stream address" hint="An rtsp:// or http(s):// address that the server can reach."><Input name="source" required maxLength={500} placeholder="rtsp://" /></Field>}
      <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">Checks</legend>{CHECKS.map(([id, name]) => <Checkbox key={id} name="checks" value={id} defaultChecked={id === 'crowd' || id === 'faces'} label={name} />)}</fieldset>
      <p className="text-xs text-muted">Each extra check uses more memory and time.</p>{error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" busy={busy}>Add camera</Button>
    </form>);
}

function CameraCard({ camera, reload }: { camera: Camera; reload: () => void }) {
  const [sending, setSending] = useState(false);
  const { busy, error, setError, run } = useAction();
  const { confirm } = useFeedback();
  const flip = () => { setSending(false); void run(async () => { const { name, kind, source, zone_id, checks } = camera; await api(`/cameras/${camera.id}`, { method: 'PUT', json: { name, kind, source, zone_id, checks, enabled: !camera.enabled } }); reload(); }); };
  const remove = async () => {
    if (await confirm({ title: `Delete ${camera.name}?`, action: 'Delete camera', danger: true })) await run(async () => { await api(`/cameras/${camera.id}`, { method: 'DELETE' }); reload(); });
  };
  const seen = camera.last_result;
  const state = !camera.enabled ? 'Paused' : { waiting: 'Waiting for a picture', live: 'Live', offline: 'Offline', error: 'Problem' }[camera.status];
  const stamp = encodeURIComponent(camera.last_frame_at ?? '');
  return <Card title={camera.name} aside={state}>
    {camera.has_preview ? <img src={`/api/cameras/${camera.id}/preview?t=${stamp}`} alt={`Latest picture from ${camera.name}`} className="aspect-video w-full rounded-lg bg-black object-contain" />
      : <div className="grid aspect-video place-items-center rounded-lg bg-sunken text-muted"><CameraIcon aria-label="No picture" /></div>}
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">{seen?.level && <LevelBadge level={seen.level} />}{seen?.people !== undefined && <span>{seen.people} people</span>}{camera.zone_name && <Badge>{camera.zone_name}</Badge>}
      {seen?.threats.map((t) => <Badge key={t.kind} tone="danger">Check: {t.kind}</Badge>)}<span className="ml-auto text-xs text-muted">{camera.last_frame_at && timeAgo(camera.last_frame_at)}</span></div>
    {camera.status_detail && <p className="mt-2 text-sm text-danger-ink">{camera.status_detail}</p>}{error && <Notice kind="error" className="mt-2">{error}</Notice>}
    <div className="mt-3 flex gap-2">{camera.kind === 'browser' && Boolean(camera.enabled) && <Button className="flex-1" variant={sending ? 'danger' : 'primary'} onClick={() => setSending(!sending)}>{sending ? 'Stop camera' : 'Start camera'}</Button>}
      <Button variant="secondary" size="icon" disabled={busy} aria-label={camera.enabled ? 'Pause' : 'Resume'} onClick={flip}>{camera.enabled ? <Pause size={16} /> : <Play size={16} />}</Button>
      <Button variant="secondary" size="icon" disabled={busy} aria-label="Delete camera" onClick={() => void remove()}><Trash2 size={16} /></Button></div>
    {sending && <Sender id={camera.id} stop={(message) => { setSending(false); setError(message); }} />}</Card>;
}

/** Sends one still picture every 5 seconds. Video never leaves this device. */
function Sender({ id, stop }: { id: number; stop: (message: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const fail = useRef(stop);
  useEffect(() => { fail.current = stop; });
  useEffect(() => {
    let stream: MediaStream | null = null, timer = 0, ended = false;
    const send = async () => {
      const source = video.current;
      if (!source || ended) return;
      if (source.videoWidth) {
        const canvas = document.createElement('canvas');
        canvas.width = source.videoWidth;
        canvas.height = source.videoHeight;
        canvas.getContext('2d')!.drawImage(source, 0, 0);
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
        if (blob && !ended) {
          const form = new FormData();
          form.append('file', blob, 'frame.jpg');
          try { await api(`/cameras/${id}/frame`, { form }); } catch (problem) { if (!ended) return fail.current((problem as Error).message); }
        }
      }
      if (!ended) timer = window.setTimeout(send, source.videoWidth ? 5000 : 300);
    };
    void (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error('insecure');
        const opened = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, facingMode: 'environment' } });
        if (ended) return opened.getTracks().forEach((t) => t.stop());
        stream = opened;
        video.current!.srcObject = opened;
        await video.current!.play();
        void send();
      } catch (problem) {
        if (!ended) fail.current((problem as Error).name === 'NotAllowedError' ? 'Camera permission was refused.' : 'No camera could be opened. Browsers also require HTTPS or localhost.');
      }
    })();
    return () => { ended = true; window.clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [id]);
  return <video ref={video} muted playsInline className="mt-3 w-full rounded-lg bg-black" aria-label="Your camera" />;
}
