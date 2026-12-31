import { useState, type FormEvent } from 'react';
import Map, { Pin, type Point } from '../components/Map';
import PlacePicker, { type Picked } from '../components/PlacePicker';
import { Card, Empty, Field, Loading, Notice, Page, Stat, Tabs, Tag } from '../components/ui';
import { api, type Camp, type Sos, type SosStatus } from '../lib/api';
import { timeAgo } from '../lib/format';
import { useAction, useApi, useEvent } from '../lib/hooks';

interface Summary { counts: Partial<Record<SosStatus, number>>; average_dispatch_minutes: number | null; beds: { total: number; free: number } }

export default function Medical() {
  const [tab, setTab] = useState<'active' | 'closed' | 'camps'>('active');
  const summary = useApi<Summary>('/medical/summary', 15_000);
  const counts = summary.data?.counts ?? {};
  return (
    <Page title="Medical dashboard" lead="Requests from pilgrims, ambulances and camp beds.">
      {summary.error && <div className="mb-4"><Notice kind="error">{summary.error}</Notice></div>}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Waiting for an answer" value={counts.requested ?? 0} />
        <Stat label="Ambulances on the way" value={counts.dispatched ?? 0} />
        <Stat label="Average time to dispatch" value={summary.data?.average_dispatch_minutes != null ? `${summary.data.average_dispatch_minutes} min` : '–'} />
        <Stat label="Free camp beds" value={summary.data ? `${summary.data.beds.free} of ${summary.data.beds.total}` : '–'} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['active', 'Active requests'], ['closed', 'Closed'], ['camps', 'Camps']]} />
      {tab === 'camps' ? <Camps changed={summary.reload} /> : <Requests key={tab} active={tab === 'active'} changed={summary.reload} />}
    </Page>
  );
}

function Requests({ active, changed }: { active: boolean; changed: () => void }) {
  const event = useEvent();
  const { data, error, reload } = useApi<Sos[]>(`/medical/sos?active=${active}`, 10_000);
  if (!data) return error ? <Notice kind="error">{error}</Notice> : <Loading />;
  if (!data.length) return <Empty>{active ? 'No active requests.' : 'No closed requests.'}</Empty>;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <ul className="space-y-4">{data.map((sos) => <li key={sos.id}><RequestCard sos={sos} reload={() => { reload(); changed(); }} /></li>)}</ul>
      <Map center={[event.lat, event.lon]} fit={data.map((s): Point => [s.lat, s.lon])} className="h-[28rem]">
        {data.map((s) => <Pin key={s.id} at={[s.lat, s.lon]} text="!" color={s.status === 'requested' ? '#dc3c3d' : '#1d4ed8'}><b>{s.reference}</b><br />{s.need}, {s.status}</Pin>)}</Map>
    </div>
  );
}

function RequestCard({ sos, reload }: { sos: Sos; reload: () => void }) {
  const [ambulance, setAmbulance] = useState(sos.ambulance ?? '');
  const [eta, setEta] = useState(String(sos.eta_minutes ?? 10));
  const { busy, error, run } = useAction();
  const move = (json: object) => void run(async () => { await api(`/medical/sos/${sos.id}`, { method: 'PATCH', json }); reload(); });
  const waiting = sos.status === 'requested' || sos.status === 'accepted';
  return (
    <Card title={<>{sos.need === 'ambulance' ? 'Ambulance' : `${sos.need[0].toUpperCase()}${sos.need.slice(1)} help`} · {sos.people} {sos.people === 1 ? 'person' : 'people'}</>} aside={timeAgo(sos.created_at)}>
      <div className="text-sm"><Tag>{sos.status}</Tag> <span className="ml-1 text-stone-600">{sos.reference}</span>
        <p className="notranslate mt-2">{sos.name ?? 'No name given'} · <a className="text-saffron-800 underline" href={`tel:${sos.phone}`}>{sos.phone}</a></p>
        {sos.details && <p className="notranslate mt-1">{sos.details}</p>}
        <a className="text-saffron-800 underline" href={`/map?to=${sos.lat},${sos.lon}&name=${sos.reference}`}>Route to this place</a>
        {sos.ambulance && <p className="mt-1">Ambulance {sos.ambulance}</p>}</div>
      {waiting && <div className="mt-4 grid grid-cols-[1fr_7rem] gap-3">
        <Field label="Ambulance"><input className="field" value={ambulance} maxLength={60} onChange={(e) => setAmbulance(e.target.value)} placeholder="Vehicle or crew" /></Field>
        <Field label="Minutes"><input className="field" type="number" min={0} max={600} value={eta} onChange={(e) => setEta(e.target.value)} /></Field></div>}
      {error && <div className="mt-3"><Notice kind="error">{error}</Notice></div>}
      <div className="mt-4 flex flex-wrap gap-2">
        {sos.status === 'requested' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => move({ status: 'accepted' })}>Accept</button>}
        {waiting && <button type="button" className="btn btn-primary" disabled={busy || !ambulance.trim()} onClick={() => move({ status: 'dispatched', ambulance: ambulance.trim(), eta_minutes: Number(eta) })}>Dispatch</button>}
        {sos.status === 'dispatched' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => move({ status: 'arrived' })}>Mark arrived</button>}
        {sos.status === 'arrived' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => move({ status: 'completed' })}>Complete</button>}
        {(waiting || sos.status === 'dispatched') && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => confirm('Cancel this request?') && move({ status: 'cancelled' })}>Cancel</button>}
      </div>
    </Card>
  );
}

function Camps({ changed }: { changed: () => void }) {
  const { data, error, reload } = useApi<Camp[]>('/camps');
  const [place, setPlace] = useState<Picked | null>(null);
  const action = useAction();
  const refresh = () => { reload(); changed(); };
  const save = (camp: Camp, values: Partial<Camp>) => void action.run(async () => {
    await api(`/camps/${camp.id}`, { method: 'PUT', json: { ...camp, is_open: Boolean(camp.is_open), ...values } }); refresh(); });
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const target = e.currentTarget, form = new FormData(target), beds = Number(form.get('beds'));
    if (place) void action.run(async () => {
      await api('/camps', { json: { name: form.get('name'), phone: form.get('phone') || null, beds, beds_free: beds, lat: place.at[0], lon: place.at[1] } });
      target.reset(); setPlace(null); refresh(); });
  };
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="space-y-3">{(error ?? action.error) && <Notice kind="error">{error ?? action.error}</Notice>}
        {data?.length === 0 && <Empty>No camps yet. Pilgrims see open camps on the map.</Empty>}
        {data?.map((camp) => <Card key={camp.id} title={camp.name} aside={camp.is_open ? 'Open' : 'Closed'}>
          <div className="flex flex-wrap items-center gap-2 text-sm"><span className="mr-auto"><b>{camp.beds_free}</b> of {camp.beds} beds free</span>
            <button type="button" className="btn btn-secondary px-3" aria-label="One bed fewer" disabled={action.busy || camp.beds_free === 0} onClick={() => save(camp, { beds_free: camp.beds_free - 1 })}>−</button>
            <button type="button" className="btn btn-secondary px-3" aria-label="One bed more" disabled={action.busy || camp.beds_free >= camp.beds} onClick={() => save(camp, { beds_free: camp.beds_free + 1 })}>+</button>
            <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => save(camp, { is_open: (!camp.is_open) as unknown as number })}>{camp.is_open ? 'Close' : 'Open'}</button>
            <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => confirm(`Delete ${camp.name}?`) && void action.run(async () => { await api(`/camps/${camp.id}`, { method: 'DELETE' }); refresh(); })}>Delete</button></div></Card>)}</div>
      <Card title="Add a camp"><form className="space-y-4" onSubmit={add}>
        <Field label="Name"><input name="name" className="field" required maxLength={120} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Beds"><input name="beds" type="number" className="field" min={0} max={10000} defaultValue={10} required /></Field>
          <Field label="Phone (optional)"><input name="phone" type="tel" className="field" maxLength={25} /></Field></div>
        <PlacePicker label="Location" value={place} onChange={setPlace} />
        <button className="btn btn-primary" disabled={!place || action.busy}>Add camp</button></form></Card>
    </div>
  );
}
