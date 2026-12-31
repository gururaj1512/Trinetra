import { Ambulance, Check, PhoneCall } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import PlacePicker, { type Picked } from '../components/PlacePicker';
import { Card, Empty, Field, Loading, Notice, Page } from '../components/ui';
import { api, type Camp, type Place, type Sos, type SosStatus } from '../lib/api';
import { dateTime } from '../lib/format';
import { useAction, useApi, useStored } from '../lib/hooks';

const NUMBERS = [['112', 'All emergencies'], ['108', 'Ambulance'], ['100', 'Police'], ['101', 'Fire'], ['1098', 'Lost children']];
const NEEDS = [['ambulance', 'Ambulance'], ['medical', 'First aid or doctor'], ['crowd', 'Crowd crush'], ['fire', 'Fire'], ['security', 'Threat or violence']];
const STEPS: [SosStatus, string][] = [['requested', 'Request received'], ['accepted', 'Accepted by the team'], ['dispatched', 'Help is on the way'], ['arrived', 'Help has arrived'], ['completed', 'Completed']];
interface Saved { reference: string; token: string }

export default function SosPage() {
  const [saved, setSaved] = useStored<Saved | null>('sos', null);
  const hospitals = useApi<Place[]>('/places?category=hospital');
  const camps = useApi<Camp[]>('/camps');
  return (
    <Page title="SOS and ambulance" lead="In danger, call first. A phone call is the fastest way to get help.">
      <div className="mb-6 flex flex-wrap gap-2">{NUMBERS.map(([number, name], i) => (
        <a key={number} href={`tel:${number}`} className={`btn ${i === 0 ? 'btn-danger' : 'btn-secondary'}`}><PhoneCall size={16} aria-hidden /> <b>{number}</b> {name}</a>))}</div>
      <div className="grid gap-6 lg:grid-cols-2">
        {saved ? <Track saved={saved} clear={() => setSaved(null)} /> : <Request onSent={setSaved} />}
        <Card title="Medical help near the event">
          {camps.data?.filter((c) => c.is_open).map((c) => <p key={c.id} className="mb-2 rounded-lg bg-stone-50 p-3 text-sm"><b>{c.name}</b> · medical camp<br />{c.beds_free} of {c.beds} beds free {c.phone && <a className="text-saffron-800 underline" href={`tel:${c.phone}`}>{c.phone}</a>}</p>)}
          {hospitals.loading && <Loading />}{hospitals.error && <Notice kind="error">{hospitals.error}</Notice>}
          <ul className="max-h-[34rem] divide-y divide-stone-100 overflow-auto text-sm">{hospitals.data?.filter((p) => p.name).slice(0, 25).map((p) => (
            <li key={p.id} className="py-2.5"><b>{p.name}</b>{p.emergency && ' · emergency ward'}<span className="block text-stone-600">{p.distance_km} km from the Sangam{p.address && ` · ${p.address}`}</span>
              <a className="mr-4 text-saffron-800 underline" href={`/map?to=${p.lat},${p.lon}&name=${encodeURIComponent(p.name!)}`}>Directions</a>{p.phone && <a className="text-saffron-800 underline" href={`tel:${p.phone}`}>{p.phone}</a>}</li>))}</ul>
          {hospitals.data?.length === 0 && <Empty>No hospitals are listed.</Empty>}
          <p className="mt-3 text-xs text-stone-600">From OpenStreetMap. Trinetra does not know whether a hospital has beds.</p>
        </Card>
      </div>
    </Page>
  );
}

function Request({ onSent }: { onSent: (saved: Saved) => void }) {
  const [place, setPlace] = useState<Picked | null>(null);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (place) void run(async () => onSent(await api<Saved>('/sos', { json: {
      need: form.get('need'), phone: form.get('phone'), name: form.get('name') || null, details: form.get('details') || null,
      people: Number(form.get('people')), lat: place.at[0], lon: place.at[1] } })));
  };
  return (
    <Card title="Send a request to the medical team"><form className="space-y-4" onSubmit={submit}>
      <Field label="What do you need?"><select name="need" className="field">{NEEDS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
      <PlacePicker label="Where are you?" value={place} onChange={setPlace} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone number"><input name="phone" type="tel" className="field" required minLength={5} maxLength={25} pattern="[0-9+\(\)\-\s]+" /></Field>
        <Field label="People who need help"><input name="people" type="number" className="field" min={1} max={1000} defaultValue={1} required /></Field></div>
      <Field label="Your name (optional)"><input name="name" className="field" maxLength={120} /></Field>
      <Field label="What happened? (optional)"><textarea name="details" className="field" rows={2} maxLength={500} /></Field>
      {error && <Notice kind="error">{error} If it is urgent, call 112.</Notice>}
      {!place && <p className="text-sm text-stone-600">Choose where you are to send the request.</p>}
      <button className="btn btn-danger w-full" disabled={busy || !place}><Ambulance size={18} aria-hidden /> Send request</button>
    </form></Card>
  );
}

function Track({ saved, clear }: { saved: Saved; clear: () => void }) {
  const headers = { 'X-Sos-Token': saved.token };
  const { data, error, reload } = useApi<Sos>(`/sos/${saved.reference}`, 10_000, headers);
  const action = useAction();
  if (!data) return <Card title="Your request">{error ? <><Notice kind="error">{error}</Notice><button type="button" className="btn btn-secondary mt-3" onClick={clear}>New request</button></> : <Loading />}</Card>;
  const closed = ['completed', 'cancelled'].includes(data.status);
  return (
    <Card title={`Request ${data.reference}`}>
      {data.status === 'requested' && <div className="mb-4"><Notice kind="warning">Waiting for the team to answer. If it is urgent, call 112 now.</Notice></div>}
      {data.status === 'cancelled' ? <Notice>This request was cancelled.</Notice> : (
        <ol className="space-y-3">{STEPS.map(([status, text]) => {
          const done = data.history.find((h) => h.status === status);
          return <li key={status} className={`flex items-center gap-3 text-sm ${done ? '' : 'text-stone-500'}`}>
            <span className={`grid size-6 place-items-center rounded-full ${done ? 'bg-green-700 text-white' : 'border-2 border-stone-300'}`}>{done && <Check size={14} aria-label="Done" />}</span>
            <span className={status === data.status ? 'font-semibold' : ''}>{text}</span>{done && <span className="ml-auto text-stone-600">{dateTime(done.at)}</span>}</li>;
        })}</ol>)}
      {data.ambulance && !closed && <p className="mt-4 rounded-lg bg-stone-50 p-3">Ambulance <b>{data.ambulance}</b>{data.eta_minutes !== null && data.status === 'dispatched' && `, about ${data.eta_minutes} minutes when sent`}</p>}
      {action.error && <Notice kind="error">{action.error}</Notice>}
      <div className="mt-5">{closed ? <button type="button" className="btn btn-primary" onClick={clear}>New request</button>
        : data.status !== 'arrived' && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => confirm('Cancel this request?') && void action.run(async () => { await api(`/sos/${saved.reference}`, { method: 'DELETE', headers }); reload(); })}>Cancel request</button>}</div>
    </Card>
  );
}
