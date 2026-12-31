import { Ambulance, ArrowRight, Check, Hospital, PhoneCall, Stethoscope, Tent } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PlacePicker, { type Picked } from '../components/forms/PlacePicker';
import { Button, Card, Checkbox, Empty, Field, Input, Loading, Notice, Page, Select, Textarea, useFeedback } from '../components/ui';
import { api, type Camp, type MySpace, type Place, type Sos, type SosStatus } from '../lib/api';
import { cn } from '../lib/cn';
import { dateTime } from '../lib/format';
import { useAction, useApi, useStored } from '../lib/hooks';
import { SOS_NEEDS } from '../lib/labels';
import { useSession } from '../lib/session';

const NUMBERS = [['112', 'All emergencies'], ['108', 'Ambulance'], ['100', 'Police'], ['101', 'Fire'], ['1098', 'Lost children']];
const STEPS: [SosStatus, string][] = [['requested', 'Request received'], ['accepted', 'Accepted by the team'], ['dispatched', 'Help is on the way'], ['arrived', 'Help has arrived'], ['completed', 'Completed']];
interface Saved { reference: string; token?: string }

export default function SosPage() {
  const { user, ready } = useSession();
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useStored<Saved | null>('sos', null);
  const mine = useApi<MySpace>(user ? '/me' : null);
  const [fresh, setFresh] = useState(false);
  const active = mine.data?.sos.find((s) => !['completed', 'cancelled'].includes(s.status));
  const wanted = params.get('ref');
  const shown: Saved | null = fresh ? null : user ? (wanted ? { reference: wanted } : active ?? saved) : saved;
  const hospitals = useApi<Place[]>('/places?category=hospital');
  const camps = useApi<Camp[]>('/camps').data?.filter((c) => c.is_open) ?? [];
  const start = () => { setSaved(null); setFresh(true); setParams({}); };
  const sent = (created: Saved) => { setFresh(false); if (user) { mine.reload(); setParams({ ref: created.reference }); } else setSaved(created); };
  return (
    <Page title="SOS and ambulance" lead="In danger, call first. A phone call is the fastest way to get help.">
      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-5">{NUMBERS.map(([number, name], i) => (
        <a key={number} href={`tel:${number}`} className={cn('flex items-center gap-3 rounded-2xl p-3.5', i === 0 ? 'bg-danger text-white max-sm:col-span-2 dark:text-[#2a0507]' : 'border border-line bg-surface hover:border-brand')}>
          <PhoneCall size={19} aria-hidden /><span><b className="block font-display text-2xl leading-none">{number}</b><span className="text-sm">{name}</span></span></a>))}</div>
      <Link to="/doctor" className="mb-6 flex items-center gap-4 rounded-2xl bg-brand p-4 text-on-brand hover:bg-brand-strong"><Stethoscope size={26} className="shrink-0" aria-hidden />
        <span className="flex-1"><b className="block font-display text-xl leading-tight">Video call with a doctor</b><span className="text-sm">Show what is wrong and hear what to do until help arrives.</span></span><ArrowRight size={20} aria-hidden /></Link>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
        {!ready || (user && mine.loading) ? <Card><Loading /></Card> : shown ? <Track key={shown.reference} saved={shown} clear={start} /> : <Request onSent={sent} />}
        <Card title="Medical help near the event" icon={Hospital}>
          {camps.map((c) => <p key={c.id} className="mb-2 flex gap-3 rounded-xl bg-good-soft p-3 text-sm text-good-ink"><Tent size={18} className="mt-0.5 shrink-0" aria-hidden /><span><b>{c.name}</b>, medical camp<br />{c.beds_free} of {c.beds} beds free{c.phone && <> · <a className="underline" href={`tel:${c.phone}`}>{c.phone}</a></>} · <Link className="underline" to={`/map?to=${c.lat},${c.lon}&name=${encodeURIComponent(c.name)}`}>Directions</Link></span></p>)}
          {hospitals.loading && <Loading />}{hospitals.error && <Notice kind="error">{hospitals.error}</Notice>}
          <ul className="max-h-[34rem] divide-y divide-line overflow-auto text-sm">{hospitals.data?.filter((p) => p.name).slice(0, 25).map((p) => (
            <li key={p.id} className="py-2.5"><b className="font-semibold">{p.name}</b>{p.emergency && ' · emergency ward'}<span className="block text-muted">{p.distance_km} km from the Sangam{p.address && ` · ${p.address}`}</span>
              <Link className="link mr-4" to={`/map?to=${p.lat},${p.lon}&name=${encodeURIComponent(p.name!)}`}>Directions</Link>{p.phone && <a className="link" href={`tel:${p.phone}`}>{p.phone}</a>}</li>))}</ul>
          {hospitals.data?.length === 0 && <Empty>No hospitals are listed.</Empty>}
          <p className="mt-3 text-xs text-muted">From OpenStreetMap. Trinetra does not know whether a hospital has beds.</p>
        </Card>
      </div>
    </Page>);
}

function Request({ onSent }: { onSent: (saved: Saved) => void }) {
  const { user } = useSession();
  const [place, setPlace] = useState<Picked | null>(null);
  const [notes, setNotes] = useState(false);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const details = [form.get('details'), notes && user?.medical_notes && `Medical notes: ${user.medical_notes}`,
      notes && user?.emergency_phone && `Family contact: ${user.emergency_name ?? ''} ${user.emergency_phone}`].filter(Boolean).join('. ').slice(0, 500);
    if (place) void run(async () => onSent(await api<Saved>('/sos', { json: {
      need: form.get('need'), phone: form.get('phone'), name: form.get('name') || null, details: details || null,
      people: Number(form.get('people')), lat: place.at[0], lon: place.at[1] } })));
  };
  return (
    <Card title="Send a request to the medical team" icon={Ambulance}><form className="space-y-4" onSubmit={submit}>
      <Field label="What do you need?"><Select name="need" options={SOS_NEEDS} /></Field>
      <PlacePicker label="Where are you?" value={place} onChange={setPlace} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Phone number"><Input name="phone" type="tel" required minLength={5} maxLength={25} pattern="[0-9+\(\)\-\s]+" defaultValue={user?.phone ?? ''} /></Field>
        <Field label="People who need help"><Input name="people" type="number" min={1} max={1000} defaultValue={1} required /></Field></div>
      <Field label="Your name (optional)"><Input name="name" maxLength={120} defaultValue={user?.name} /></Field>
      <Field label="What happened? (optional)"><Textarea name="details" rows={2} maxLength={300} /></Field>
      {(user?.medical_notes || user?.emergency_phone) && <Checkbox checked={notes} onChange={(e) => setNotes(e.target.checked)} label="Send my medical notes and family contact too" hint="From your profile. Leave this off when you ask for someone else." />}
      {error && <Notice kind="error">{error} If it is urgent, call 112.</Notice>}
      {!place && <p className="text-sm text-muted">Choose where you are to send the request.</p>}
      <Button type="submit" variant="danger" size="lg" className="w-full" busy={busy} disabled={!place}><Ambulance size={19} aria-hidden /> Send request</Button>
    </form></Card>);
}

function Track({ saved, clear }: { saved: Saved; clear: () => void }) {
  const headers: Record<string, string> = saved.token ? { 'X-Sos-Token': saved.token } : {};
  const { data, error, reload } = useApi<Sos>(`/sos/${saved.reference}`, 10_000, headers);
  const { confirm } = useFeedback();
  const action = useAction();
  if (!data) return <Card title="Your request">{error ? <><Notice kind="error">{error}</Notice><Button variant="secondary" className="mt-3" onClick={clear}>New request</Button></> : <Loading />}</Card>;
  const closed = ['completed', 'cancelled'].includes(data.status);
  const cancel = async () => {
    if (await confirm({ title: 'Cancel this request?', text: 'The medical team stops working on it.', action: 'Cancel request', danger: true }))
      await action.run(async () => { await api(`/sos/${saved.reference}`, { method: 'DELETE', headers }); reload(); });
  };
  return (
    <Card title={`Request ${data.reference}`} icon={Ambulance}>
      {data.status === 'requested' && <Notice kind="warning" className="mb-4">Waiting for the team to answer. If it is urgent, call 112 now.</Notice>}
      {data.ambulance && !closed && <p className="mb-4 rounded-xl bg-brand-soft p-4 text-brand"><b className="font-display text-xl">{data.ambulance}</b>{data.eta_minutes !== null && data.status === 'dispatched' && <span className="block text-sm">About {data.eta_minutes} minutes when it was sent</span>}</p>}
      {data.status === 'cancelled' ? <Notice>This request was cancelled.</Notice> : (
        <ol className="space-y-3">{STEPS.map(([status, text]) => {
          const done = data.history.find((h) => h.status === status);
          return <li key={status} className={cn('flex items-center gap-3 text-sm', !done && 'text-muted')}>
            <span className={cn('grid size-7 place-items-center rounded-full', done ? 'bg-brand text-on-brand' : 'border-2 border-line-strong')}>{done && <Check size={15} aria-label="Done" />}</span>
            <span className={status === data.status ? 'font-semibold' : ''}>{text}</span>{done && <span className="ml-auto text-muted">{dateTime(done.at)}</span>}</li>;
        })}</ol>)}
      {action.error && <Notice kind="error" className="mt-4">{action.error}</Notice>}
      <div className="mt-5">{closed ? <Button onClick={clear}>New request</Button>
        : data.status !== 'arrived' && <Button variant="secondary" disabled={action.busy} onClick={() => void cancel()}>Cancel request</Button>}</div>
    </Card>);
}
