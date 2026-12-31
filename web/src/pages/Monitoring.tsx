import { Camera as CameraIcon, Check, Pause, Play, Plus, Trash2, Video } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Map, { Dot, LEVEL_COLORS } from '../components/Map';
import PlacePicker, { type Picked } from '../components/PlacePicker';
import { Card, Empty, Field, LevelBadge, Loading, Notice, Page, Stat, Tag } from '../components/ui';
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
    <Page title="Monitoring" lead="Live crowd levels, alerts and cameras." actions={<Link to="/analysis" className="btn btn-primary"><Video size={16} aria-hidden /> Analyse footage</Link>}>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Highest crowd level" value={<LevelBadge level={crowd.data?.worst ?? null} />} />
        <Stat label="People in view of cameras" value={measured ? people.toLocaleString('en-IN') : '–'} note={`${measured} of ${zones.length} zones reporting`} />
        <Stat label="Open alerts" value={alerts.data?.filter((a) => a.status === 'open').length ?? '–'} />
        <Stat label="Cameras live" value={cameras.data ? `${cameras.data.filter((c) => c.status === 'live' && c.enabled).length} of ${cameras.data.length}` : '–'} /></div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Alerts alerts={alerts} />
        <Card title="Zones"><Map center={[event.lat, event.lon]} zoom={13} className="h-72">{zones.map((z) => <Dot key={z.id} at={[z.lat, z.lon]} radius={10} color={z.level ? LEVEL_COLORS[z.level] : '#78716c'} label={z.name} />)}</Map>
          <ul className="mt-3 divide-y divide-stone-100 text-sm">{zones.map((z) => <li key={z.id} className="flex items-center gap-3 py-2"><span className="flex-1">{z.name}{z.measured_at && <span className="block text-xs text-stone-600">about {z.people} people, {timeAgo(z.measured_at)}</span>}</span><LevelBadge level={z.level} /></li>)}</ul>
          <ZoneEditor changed={crowd.reload} /></Card></div>
      <Cameras cameras={cameras} />
    </Page>);
}

function Alerts({ alerts }: { alerts: ReturnType<typeof useApi<Alert[]>> }) {
  const { busy, error, run } = useAction();
  const update = (alert: Alert, status: Alert['status']) => void run(async () => { await api(`/alerts/${alert.id}`, { method: 'PATCH', json: { status } }); alerts.reload(); });
  const color = { critical: 'border-l-red-700', warning: 'border-l-amber-500', info: 'border-l-sky-600' };
  return <Card title="Alerts">{(error ?? alerts.error) && <Notice kind="error">{error ?? alerts.error}</Notice>}{alerts.loading && <Loading />}
    {alerts.data?.length === 0 && <Empty>No alerts. New ones appear here automatically.</Empty>}
    <ul className="max-h-[36rem] space-y-3 overflow-auto">{alerts.data?.map((a) => <li key={a.id} className={`flex gap-3 rounded-lg border border-l-4 border-stone-200 p-3 text-sm ${color[a.severity]}`}>
      {a.snapshot && <a href={mediaUrl(a.snapshot)} target="_blank" rel="noreferrer"><img src={mediaUrl(a.snapshot)} alt="Frame" className="size-20 rounded object-cover" /></a>}
      <div className="min-w-0 flex-1"><p className="font-semibold">{a.title}</p><p className="text-stone-600"><span className="capitalize">{a.severity}</span> · {timeAgo(a.updated_at)}{a.status === 'acknowledged' && ' · being handled'}</p>{a.detail && <p>{a.detail}</p>}
        <div className="mt-2 flex flex-wrap gap-3">{a.link && a.link !== '/monitoring' && <Link to={a.link} className="font-semibold text-saffron-800 underline">Open</Link>}
          {a.status === 'open' && <button type="button" disabled={busy} onClick={() => update(a, 'acknowledged')} className="font-semibold text-saffron-800 underline">I am handling this</button>}
          <button type="button" disabled={busy} onClick={() => update(a, 'resolved')} className="flex items-center gap-1 font-semibold text-saffron-800 underline"><Check size={14} aria-hidden /> Resolve</button></div></div></li>)}</ul></Card>;
}

function ZoneEditor({ changed }: { changed: () => void }) {
  const zones = useApi<Zone[]>('/zones');
  const [place, setPlace] = useState<Picked | null>(null);
  const { busy, error, run } = useAction();
  const refresh = () => { zones.reload(); changed(); };
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const target = e.currentTarget, form = new FormData(target);
    if (place) void run(async () => { await api('/zones', { json: { name: form.get('name'), kind: form.get('kind'), area_m2: Number(form.get('area')) || null, lat: place.at[0], lon: place.at[1] } }); target.reset(); setPlace(null); refresh(); });
  };
  return <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Edit zones and assembly points</summary>
    {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
    <ul className="my-3 divide-y divide-stone-100">{zones.data?.map((z) => <li key={z.id} className="flex items-center gap-2 py-1.5"><span className="flex-1">{z.name}</span><Tag>{z.kind === 'crowd' ? 'Crowd zone' : 'Assembly point'}</Tag>
      <button type="button" disabled={busy} aria-label={`Delete ${z.name}`} className="p-2" onClick={() => confirm(`Delete ${z.name} and its readings?`) && void run(async () => { await api(`/zones/${z.id}`, { method: 'DELETE' }); refresh(); })}><Trash2 size={16} /></button></li>)}</ul>
    <form className="space-y-3" onSubmit={add}><div className="grid gap-3 sm:grid-cols-3"><Field label="Name"><input name="name" className="field" required maxLength={80} /></Field>
      <Field label="Kind"><select name="kind" className="field"><option value="crowd">Crowd zone</option><option value="assembly">Assembly point</option></select></Field><Field label="Area in view, m²"><input name="area" type="number" min={1} className="field" /></Field></div>
      <PlacePicker label="Location" value={place} onChange={setPlace} /><button className="btn btn-primary" disabled={!place || busy}>Add</button></form></details>;
}

function Cameras({ cameras }: { cameras: ReturnType<typeof useApi<Camera[]>> }) {
  const [adding, setAdding] = useState(false);
  return <section className="mt-8"><div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-semibold">Cameras</h2>
    <button type="button" className="btn btn-secondary" onClick={() => setAdding(!adding)} aria-expanded={adding}><Plus size={16} aria-hidden /> Add camera</button></div>
    {adding && <AddCamera done={() => { setAdding(false); cameras.reload(); }} />}{cameras.error && <Notice kind="error">{cameras.error}</Notice>}
    {cameras.data?.length === 0 && !adding && <Empty>No cameras yet. Add this device's camera or a network stream.</Empty>}
    <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{cameras.data?.map((c) => <li key={c.id}><CameraCard camera={c} reload={cameras.reload} /></li>)}</ul></section>;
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
  return <Card className="mb-4"><form className="space-y-4" onSubmit={submit}><div className="grid gap-4 md:grid-cols-3"><Field label="Name"><input name="name" className="field" required maxLength={80} /></Field>
    <Field label="Type"><select className="field" value={kind} onChange={(e) => setKind(e.target.value)}><option value="browser">This device's camera</option><option value="stream">Network stream</option></select></Field>
    <Field label="Zone"><select name="zone" className="field"><option value="">Not set</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></Field></div>
    {kind === 'stream' && <Field label="Stream address" hint="An rtsp:// or http(s):// address that the server can reach."><input name="source" className="field" required maxLength={500} placeholder="rtsp://" /></Field>}
    <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="mb-1 font-medium">Checks</legend>{CHECKS.map(([id, name]) => <label key={id} className="flex items-center gap-2"><input type="checkbox" name="checks" value={id} defaultChecked={id === 'crowd' || id === 'faces'} /> {name}</label>)}</fieldset>
    <p className="text-xs text-stone-600">Each extra check uses more memory and time.</p>{error && <Notice kind="error">{error}</Notice>}<button className="btn btn-primary" disabled={busy}>Add camera</button></form></Card>;
}

function CameraCard({ camera, reload }: { camera: Camera; reload: () => void }) {
  const [sending, setSending] = useState(false);
  const { busy, error, setError, run } = useAction();
  const seen = camera.last_result;
  const state = !camera.enabled ? 'Paused' : { waiting: 'Waiting for a picture', live: 'Live', offline: 'Offline', error: 'Problem' }[camera.status];
  const stamp = encodeURIComponent(camera.last_frame_at ?? '');
  return <Card title={camera.name} aside={state}>
    {camera.has_preview ? <img src={`/api/cameras/${camera.id}/preview?t=${stamp}`} alt={`Latest picture from ${camera.name}`} className="aspect-video w-full rounded-lg bg-stone-900 object-contain" />
      : <div className="grid aspect-video place-items-center rounded-lg bg-stone-100 text-stone-500"><CameraIcon aria-label="No picture" /></div>}
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">{seen?.level && <LevelBadge level={seen.level} />}{seen?.people !== undefined && <span>{seen.people} people</span>}{camera.zone_name && <Tag>{camera.zone_name}</Tag>}
      {seen?.threats.map((t) => <Tag key={t.kind}>Check: {t.kind}</Tag>)}<span className="ml-auto text-xs text-stone-600">{camera.last_frame_at && timeAgo(camera.last_frame_at)}</span></div>
    {camera.status_detail && <p className="mt-2 text-sm text-red-800">{camera.status_detail}</p>}{error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
    <div className="mt-3 flex gap-2">{camera.kind === 'browser' && Boolean(camera.enabled) && <button type="button" className={`btn flex-1 ${sending ? 'btn-danger' : 'btn-primary'}`} onClick={() => setSending(!sending)}>{sending ? 'Stop camera' : 'Start camera'}</button>}
      <button type="button" className="btn btn-secondary px-3" disabled={busy} aria-label={camera.enabled ? 'Pause' : 'Resume'} onClick={() => { setSending(false); void run(async () => { const { name, kind, source, zone_id, checks } = camera; await api(`/cameras/${camera.id}`, { method: 'PUT', json: { name, kind, source, zone_id, checks, enabled: !camera.enabled } }); reload(); }); }}>{camera.enabled ? <Pause size={16} /> : <Play size={16} />}</button>
      <button type="button" className="btn btn-secondary px-3" disabled={busy} aria-label="Delete camera" onClick={() => confirm(`Delete ${camera.name}?`) && void run(async () => { await api(`/cameras/${camera.id}`, { method: 'DELETE' }); reload(); })}><Trash2 size={16} /></button></div>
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
  return <video ref={video} muted playsInline className="mt-3 w-full rounded-lg bg-stone-900" aria-label="Your camera" />;
}
