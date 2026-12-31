import { Ambulance, BedDouble, Check, Clock, MapPinned, Minus, PhoneCall, PhoneMissed, Plus, Siren, Stethoscope, Tent, Trash2, Video } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Advice, DutySwitch, useTeamCalls } from '../components/calls/TeamCalls';
import PlacePicker, { type Picked } from '../components/forms/PlacePicker';
import Map, { Pin, type Point } from '../components/map/Map';
import { Badge, Button, Card, Dialog, Empty, Field, Input, Loading, Notice, Page, Stat, Tabs, useFeedback } from '../components/ui';
import { api, type Camp, type Sos, type SosStatus } from '../lib/api';
import { CALL_STATUS, reasonName, type Call } from '../lib/calls';
import { clock, timeAgo } from '../lib/format';
import { useAction, useApi, useEvent } from '../lib/hooks';
import { ROLE_NAMES, SOS_STATUS, sosName } from '../lib/labels';
import { useSession } from '../lib/session';

interface Summary { counts: Partial<Record<SosStatus, number>>; average_dispatch_minutes: number | null; beds: { total: number; free: number } }

const TABS = ['active', 'calls', 'closed', 'camps'] as const;

export default function Medical() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((name) => name === params.get('tab')) ?? 'active';
  const summary = useApi<Summary>('/medical/summary', 15_000);
  const callsNow = useApi<CallList>('/calls', 10_000);
  const calls = callsNow.data;
  const counts = summary.data?.counts ?? {};
  return (
    <Page title="Medical desk" lead={can('sos.manage') ? 'Video calls, requests from pilgrims, ambulances and camp beds.' : 'You can follow requests here. The medical team answers them.'}
      actions={can('calls.answer') && <DutySwitch />}>
      {summary.error && <Notice kind="error" className="mb-4">{summary.error}</Notice>}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Siren} tone={counts.requested ? 'danger' : 'good'} label="Waiting for an answer" value={counts.requested ?? 0} />
        <Stat icon={Ambulance} label="Ambulances on the way" value={counts.dispatched ?? 0} />
        <Stat icon={Clock} label="Average time to dispatch" value={summary.data?.average_dispatch_minutes != null ? `${summary.data.average_dispatch_minutes} min` : '–'} />
        <Stat icon={BedDouble} label="Free camp beds" value={summary.data ? `${summary.data.beds.free} of ${summary.data.beds.total}` : '–'} />
      </div>
      <Tabs value={tab} onChange={(next) => setParams(next === 'active' ? {} : { tab: next })} tabs={[['active', 'Active requests', counts.requested], ['calls', 'Video calls', calls?.to_call_back], ['closed', 'Closed'], ['camps', 'Camps']]}>
        {tab === 'camps' ? <Camps changed={summary.reload} /> : tab === 'calls' ? <VideoCalls list={calls} error={callsNow.error} reload={callsNow.reload} /> : <Requests key={tab} active={tab === 'active'} changed={summary.reload} />}
      </Tabs>
    </Page>);
}

interface CallList { calls: Call[]; on_duty: number; free: number; answered: number; to_call_back: number; average_wait_seconds: number | null }

function VideoCalls({ list, error, reload }: { list: CallList | null; error: string | null; reload: () => void }) {
  const { user, can } = useSession();
  const team = useTeamCalls();
  const [writing, setWriting] = useState<Call | null>(null);
  const action = useAction();
  if (!list) return error ? <Notice kind="error">{error}</Notice> : <Loading />;
  const talked = (c: Call) => (c.answered_at && c.ended_at ? ` · ${clock((new Date(c.ended_at).getTime() - new Date(c.answered_at).getTime()) / 1000)} min` : '');
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Stethoscope} label="On duty now" value={list.on_duty} note={`${list.free} free`} />
        <Stat icon={PhoneCall} label="Calls answered" value={list.answered} />
        <Stat icon={Clock} label="Average time to pick up" value={list.average_wait_seconds !== null ? `${list.average_wait_seconds} s` : '–'} />
        <Stat icon={PhoneMissed} tone={list.to_call_back ? 'danger' : 'good'} label="To call back" value={list.to_call_back} />
      </div>
      {action.error && <Notice kind="error">{action.error}</Notice>}
      {list.calls.length === 0 ? <Empty icon={Video}>No video calls yet. While you are on duty, new ones ring on every page.</Empty>
        : <ul className="space-y-3">{list.calls.map((c) => (
          <li key={c.reference} className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border bg-surface p-4 text-sm shadow-card ${c.status === 'missed' && !c.called_back_by ? 'border-danger' : 'border-line'}`}>
            <div className="min-w-64 flex-1"><p className="flex flex-wrap items-center gap-2"><b className="font-display text-lg leading-tight">{reasonName(c.reason)}</b><Badge tone={CALL_STATUS[c.status][1]}>{CALL_STATUS[c.status][0]}</Badge>{c.sos_reference && <Badge tone="warn" icon={Ambulance}>{c.sos_reference}</Badge>}</p>
              <p className="mt-1 text-muted"><span className="notranslate">{c.name ?? 'No name given'}</span>{c.caller_role && c.caller_role !== 'pilgrim' && `, called by ${ROLE_NAMES[c.caller_role].toLowerCase()}`} · {timeAgo(c.created_at)}{c.doctor && <> · <span className="notranslate">{c.doctor}</span></>}{talked(c)}</p>
              {c.details && <p className="notranslate mt-1">{c.details}</p>}
              {c.advice && <p className="notranslate mt-1"><b className="font-semibold">Advice:</b> {c.advice}</p>}
              {c.called_back_by && <p className="mt-1 text-good-ink">Called back by <span className="notranslate">{c.called_back_by}</span></p>}</div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary" size="sm"><a href={`tel:${c.phone}`}><PhoneCall size={15} aria-hidden /> <span className="notranslate">{c.phone}</span></a></Button>
              {c.status === 'active' && c.answered_by === user?.id && <Button size="sm" onClick={() => team.open(c.reference)}><Video size={15} aria-hidden /> Return to the call</Button>}
              {c.status === 'missed' && !c.called_back_by && can('calls.answer') && <Button size="sm" disabled={action.busy} onClick={() => void action.run(async () => { await api(`/calls/${c.reference}`, { method: 'PATCH', json: { called_back: true } }); reload(); })}><Check size={15} aria-hidden /> Called back</Button>}
              {c.status === 'ended' && c.answered_by === user?.id && <Button variant="secondary" size="sm" onClick={() => setWriting(c)}>{c.advice ? 'Change the advice' : 'Write advice'}</Button>}
            </div></li>))}</ul>}
      {writing && <Dialog open onOpenChange={() => setWriting(null)} title={reasonName(writing.reason)} description={writing.reference}><Advice call={writing} onSaved={() => { setWriting(null); reload(); }} /></Dialog>}
    </div>);
}

function Requests({ active, changed }: { active: boolean; changed: () => void }) {
  const event = useEvent();
  const { data, error, reload } = useApi<Sos[]>(`/medical/sos?active=${active}`, 10_000);
  if (!data) return error ? <Notice kind="error">{error}</Notice> : <Loading />;
  if (!data.length) return <Empty icon={Siren}>{active ? 'No active requests. New ones appear here by themselves.' : 'No closed requests.'}</Empty>;
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <ul className="space-y-4">{data.map((sos) => <li key={sos.id}><RequestCard sos={sos} reload={() => { reload(); changed(); }} /></li>)}</ul>
      <Map center={[event.lat, event.lon]} fit={data.map((s): Point => [s.lat, s.lon])} className="h-[30rem] lg:sticky lg:top-20">
        {data.map((s) => <Pin key={s.id} at={[s.lat, s.lon]} text="!" color={s.status === 'requested' ? '#b9252b' : '#0b5a73'}><b>{s.reference}</b><br />{sosName(s.need)}, {SOS_STATUS[s.status][0].toLowerCase()}</Pin>)}</Map>
    </div>);
}

interface Near { id: number; name: string; phone: string | null; beds_free: number; distance_km: number; drive_minutes: number | null }

function RequestCard({ sos, reload }: { sos: Sos; reload: () => void }) {
  const manage = useSession().can('sos.manage');
  const waiting = sos.status === 'requested' || sos.status === 'accepted';
  const camps = useApi<Near[]>(manage && waiting ? `/medical/sos/${sos.id}/camps` : null).data;
  const suggested = camps?.find((c) => c.drive_minutes !== null)?.drive_minutes;
  const [ambulance, setAmbulance] = useState(sos.ambulance ?? '');
  const [eta, setEta] = useState<string | null>(sos.eta_minutes === null ? null : String(sos.eta_minutes));
  const minutes = eta ?? String(suggested ?? 10);
  const { busy, error, run } = useAction();
  const { confirm, toast } = useFeedback();
  const move = (json: { status: SosStatus; ambulance?: string; eta_minutes?: number }) => void run(async () => {
    await api(`/medical/sos/${sos.id}`, { method: 'PATCH', json });
    toast(`${sos.reference}: ${SOS_STATUS[json.status][0].toLowerCase()}`);
    reload();
  });
  const cancel = async () => {
    if (await confirm({ title: `Cancel ${sos.reference}?`, text: 'The person sees that the request was cancelled.', action: 'Cancel request', danger: true })) move({ status: 'cancelled' });
  };
  const [status, tone] = SOS_STATUS[sos.status];
  return (
    <Card title={`${sosName(sos.need)}, ${sos.people} ${sos.people === 1 ? 'person' : 'people'}`} aside={timeAgo(sos.created_at)} className={sos.status === 'requested' ? 'border-danger' : undefined}>
      <div className="space-y-1.5 text-sm"><p className="flex items-center gap-2"><Badge tone={tone}>{status}</Badge> <span className="text-muted">{sos.reference}</span></p>
        <p className="notranslate">{sos.name ?? 'No name given'} · <a className="link" href={`tel:${sos.phone}`}>{sos.phone}</a></p>
        {sos.details && <p className="notranslate">{sos.details}</p>}
        <Link className="link inline-flex items-center gap-1" to={`/map?to=${sos.lat},${sos.lon}&name=${sos.reference}`}><MapPinned size={15} aria-hidden /> Show on the map</Link>
        {sos.ambulance && <p>Ambulance <b>{sos.ambulance}</b></p>}</div>
      {camps && camps.length > 0 && <ul className="mt-3 space-y-1 rounded-xl bg-sunken p-3 text-sm">{camps.map((c) => (
        <li key={c.id} className="flex items-center gap-2"><Tent size={15} className="text-brand" aria-hidden /><b className="font-semibold">{c.name}</b><span className="ml-auto text-muted">{c.drive_minutes !== null ? `${c.drive_minutes} min drive` : `${c.distance_km} km`} · {c.beds_free} beds</span></li>))}
        <li className="text-xs text-muted">Driving time without traffic or crowds.</li></ul>}
      {manage && waiting && <div className="mt-4 grid grid-cols-[1fr_7rem] gap-3">
        <Field label="Ambulance"><Input value={ambulance} maxLength={60} onChange={(e) => setAmbulance(e.target.value)} placeholder="Vehicle or crew" /></Field>
        <Field label="Minutes"><Input type="number" min={0} max={600} value={minutes} onChange={(e) => setEta(e.target.value)} /></Field></div>}
      {error && <Notice kind="error" className="mt-3">{error}</Notice>}
      {manage && <div className="mt-4 flex flex-wrap gap-2">
        {sos.status === 'requested' && <Button variant="secondary" disabled={busy} onClick={() => move({ status: 'accepted' })}>Accept</Button>}
        {waiting && <Button disabled={busy || !ambulance.trim()} onClick={() => move({ status: 'dispatched', ambulance: ambulance.trim(), eta_minutes: Number(minutes) })}>Send ambulance</Button>}
        {sos.status === 'dispatched' && <Button disabled={busy} onClick={() => move({ status: 'arrived' })}>Mark arrived</Button>}
        {sos.status === 'arrived' && <Button disabled={busy} onClick={() => move({ status: 'completed' })}>Complete</Button>}
        {(waiting || sos.status === 'dispatched') && <Button variant="ghost" disabled={busy} onClick={() => void cancel()}>Cancel</Button>}
      </div>}
    </Card>);
}

function Camps({ changed }: { changed: () => void }) {
  const manage = useSession().can('camps.manage');
  const { data, error, reload } = useApi<Camp[]>('/camps');
  const [place, setPlace] = useState<Picked | null>(null);
  const action = useAction();
  const { confirm, toast } = useFeedback();
  const refresh = () => { reload(); changed(); };
  const save = (camp: Camp, values: { beds_free?: number; is_open?: boolean }) => void action.run(async () => {
    await api(`/camps/${camp.id}`, { method: 'PUT', json: { ...camp, is_open: Boolean(camp.is_open), ...values } }); refresh(); });
  const remove = async (camp: Camp) => {
    if (await confirm({ title: `Delete ${camp.name}?`, text: 'Pilgrims no longer see it on the map.', action: 'Delete camp', danger: true }))
      await action.run(async () => { await api(`/camps/${camp.id}`, { method: 'DELETE' }); refresh(); });
  };
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const target = e.currentTarget, form = new FormData(target), beds = Number(form.get('beds'));
    if (place) void action.run(async () => {
      await api('/camps', { json: { name: form.get('name'), phone: form.get('phone') || null, beds, beds_free: beds, lat: place.at[0], lon: place.at[1] } });
      target.reset(); setPlace(null); refresh(); toast('Camp added'); });
  };
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <div className="space-y-3">{(error ?? action.error) && <Notice kind="error">{error ?? action.error}</Notice>}
        {data?.length === 0 && <Empty icon={Tent}>No camps yet. Pilgrims see open camps on the map.</Empty>}
        {data?.map((camp) => <Card key={camp.id} title={camp.name} aside={<Badge tone={camp.is_open ? 'good' : 'neutral'}>{camp.is_open ? 'Open' : 'Closed'}</Badge>}>
          <div className="mb-3 h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`${camp.beds_free} of ${camp.beds} beds free`}><div className="h-full rounded-full bg-brand" style={{ width: `${camp.beds ? (100 * camp.beds_free) / camp.beds : 0}%` }} /></div>
          <div className="flex flex-wrap items-center gap-2 text-sm"><span className="mr-auto"><b>{camp.beds_free}</b> of {camp.beds} beds free</span>
            {manage && <><Button variant="secondary" size="icon" aria-label="One bed fewer" disabled={action.busy || camp.beds_free === 0} onClick={() => save(camp, { beds_free: camp.beds_free - 1 })}><Minus size={16} /></Button>
              <Button variant="secondary" size="icon" aria-label="One bed more" disabled={action.busy || camp.beds_free >= camp.beds} onClick={() => save(camp, { beds_free: camp.beds_free + 1 })}><Plus size={16} /></Button>
              <Button variant="secondary" disabled={action.busy} onClick={() => save(camp, { is_open: !camp.is_open })}>{camp.is_open ? 'Close' : 'Open'}</Button>
              <Button variant="ghost" size="icon" aria-label={`Delete ${camp.name}`} disabled={action.busy} onClick={() => void remove(camp)}><Trash2 size={16} /></Button></>}</div></Card>)}</div>
      {manage && <Card title="Add a camp" icon={Tent}><form className="space-y-4" onSubmit={add}>
        <Field label="Name"><Input name="name" required maxLength={120} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Beds"><Input name="beds" type="number" min={0} max={10000} defaultValue={10} required /></Field>
          <Field label="Phone (optional)"><Input name="phone" type="tel" maxLength={25} /></Field></div>
        <PlacePicker label="Location" value={place} onChange={setPlace} />
        <Button type="submit" disabled={!place} busy={action.busy}>Add camp</Button></form></Card>}
    </div>);
}
