import { Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import CaseReview from '../components/CaseReview';
import PhotoInput, { type Photo } from '../components/PhotoInput';
import PlacePicker, { type Picked } from '../components/PlacePicker';
import { Card, Field, Notice, Page, Tabs } from '../components/ui';
import { api } from '../lib/api';
import { dateTime } from '../lib/format';
import { useAction, useStored } from '../lib/hooks';
import { useSession } from '../lib/session';

type Tab = 'missing' | 'found' | 'track' | 'review';
interface Saved { reference: string; token: string; label: string }

export default function LostFound() {
  const { role } = useSession();
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useStored<Saved[]>('lost-found-reports', []);
  const staff = role === 'admin';
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested ?? (staff ? 'review' : 'missing');
  return (
    <Page title="Lost & Found" lead="Photos are compared automatically with other reports and with camera footage. A person on the team checks every match before anyone is contacted.">
      <Tabs value={tab} onChange={(next) => setParams({ tab: next })}
        tabs={[...(staff ? [['review', 'Review reports'] as [Tab, string]] : []), ['missing', 'Someone is missing'], ['found', 'I found someone'], ['track', 'Check a report']]} />
      {tab === 'review' && (staff ? <CaseReview /> : <Notice>Sign in as control room staff to review reports.</Notice>)}
      {(tab === 'missing' || tab === 'found') && <Report key={tab} kind={tab} onSaved={(s) => setSaved([s, ...saved].slice(0, 10))} />}
      {tab === 'track' && <Track saved={saved} forget={(reference) => setSaved(saved.filter((s) => s.reference !== reference))} />}
    </Page>
  );
}

interface Created { reference: string; token: string; warnings: string[]; possible_matches: number }

function Report({ kind, onSaved }: { kind: 'missing' | 'found'; onSaved: (saved: Saved) => void }) {
  const missing = kind === 'missing';
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [place, setPlace] = useState<Picked | null>(null);
  const [done, setDone] = useState<Created | null>(null);
  const { busy, error, run } = useAction();
  const usable = photos.filter((p) => !p.error);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const seen = form.get('seen_at');
    for (const key of [...form.keys()]) if (form.get(key) === '') form.delete(key);
    if (seen) form.set('seen_at', new Date(String(seen)).toISOString());
    form.set('kind', kind);
    form.set('consent', 'true');
    for (const photo of usable) {
      form.append('photos', photo.file);
      form.append('face_index', String(photo.chosen));
    }
    if (place) {
      form.set('lat', String(place.at[0]));
      form.set('lon', String(place.at[1]));
      if (!form.get('place')) form.set('place', place.name);
    }
    void run(async () => {
      const created = await api<Created>('/lost-found/cases', { form });
      onSaved({ reference: created.reference, token: created.token, label: String(form.get('name') ?? (missing ? 'Missing person' : 'Found person')) });
      setDone(created);
      window.scrollTo({ top: 0 });
    });
  };
  if (done) return (
    <Card title="Report received" className="max-w-2xl"><div className="space-y-4">
      <Notice kind="success">{done.possible_matches > 0 ? 'There is a possible match already. The team will check it and call you.' : 'The search has started. The team will call you if someone is found.'}</Notice>
      {done.warnings.map((w) => <Notice key={w} kind="warning">{w}</Notice>)}
      <p className="text-sm">Keep these to check the report from another phone. They are also saved in this browser.</p>
      <dl className="notranslate grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 rounded-lg bg-stone-50 p-4"><dt>Reference</dt><dd className="font-mono font-semibold">{done.reference}</dd><dt>Private code</dt><dd className="font-mono font-semibold break-all">{done.token}</dd></dl>
    </div></Card>);
  return (
    <form onSubmit={submit} className="grid items-start gap-6 lg:grid-cols-2">
      <Card title={missing ? 'Photos of the missing person' : 'Photos of the person you found'}><div className="space-y-4">
        {missing && <Notice kind="warning">For a missing child, also call <a className="font-semibold underline" href="tel:1098">1098</a> or <a className="font-semibold underline" href="tel:112">112</a> now.</Notice>}
        <p className="text-sm text-stone-600">Use up to 4 recent photos with the face looking at the camera. Different angles improve the search.</p>
        <PhotoInput photos={photos} onChange={setPhotos} />
        <PlacePicker label={missing ? 'Where were they last seen?' : 'Where is the person now?'} value={place} onChange={setPlace} />
        <Field label="Describe the place (optional)"><input name="place" className="field" maxLength={120} placeholder="For example, near Sector 4 gate" /></Field></div></Card>
      <Card title="Details"><div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={missing ? 'Their name' : 'Their name, if known'}><input name="name" className="field" required={missing} maxLength={120} /></Field>
          <Field label={missing ? 'Age' : 'Approximate age'}><input name="age" type="number" min={0} max={120} className="field" /></Field>
          <Field label="Gender"><select name="gender" className="field"><option value="">Not given</option><option>Female</option><option>Male</option><option>Other</option></select></Field>
          <Field label="Languages they speak"><input name="languages" className="field" maxLength={120} /></Field></div>
        <Field label="Clothing"><input name="clothing" className="field" maxLength={500} placeholder="Colours and type" /></Field>
        <Field label="Anything else that helps"><textarea name="description" className="field" rows={3} maxLength={500} placeholder="Height, marks, medical needs" /></Field>
        <Field label={missing ? 'Last seen at' : 'Found at'}><input name="seen_at" type="datetime-local" className="field" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your name"><input name="contact_name" className="field" required maxLength={120} autoComplete="name" /></Field>
          <Field label="Your phone"><input name="contact_phone" type="tel" className="field" required minLength={5} maxLength={25} pattern="[0-9+\(\)\-\s]+" autoComplete="tel" /></Field></div>
        <label className="flex gap-3 text-sm"><input type="checkbox" required className="mt-1 size-4" /> <span>I agree that these photos and details are used for this search. They are deleted 7 days after the case closes, or at once if I withdraw the report.</span></label>
        {error && <Notice kind="error">{error}</Notice>}
        <button className="btn btn-primary w-full" disabled={busy || usable.length === 0}><Search size={16} aria-hidden /> {busy ? 'Sending…' : 'Send report and search'}</button>
        {usable.length === 0 && <p className="text-sm text-stone-600">Add a photo with a clear face to continue.</p>}</div></Card>
    </form>);
}

interface Status {
  reference: string; kind: 'missing' | 'found'; status: string; name: string | null; created_at: string; being_reviewed: number;
  confirmed_sightings: { source: string; seen_at: string | null; reviewed_at: string; place: string | null; lat: number | null; lon: number | null }[];
}
const STATES: Record<string, string> = { open: 'Search is active', reunited: 'Reunited', closed: 'Closed', withdrawn: 'Withdrawn' };

function Track({ saved, forget }: { saved: Saved[]; forget: (reference: string) => void }) {
  const [reference, setReference] = useState(saved[0]?.reference ?? '');
  const [token, setToken] = useState(saved[0]?.token ?? '');
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, error, run } = useAction();
  const load = (ref = reference, code = token) => void run(async () => {
    setStatus(null);
    setStatus(await api(`/lost-found/track/${encodeURIComponent(ref.trim())}`, { headers: { 'X-Case-Token': code.trim() } }));
  });
  const withdraw = () => confirm('Withdraw this report? The search stops and the photos are deleted. This cannot be undone.') && void run(async () => {
    await api(`/lost-found/track/${encodeURIComponent(reference.trim())}`, { method: 'DELETE', headers: { 'X-Case-Token': token.trim() } });
    forget(reference);
    setStatus(null);
  });
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Card title="Find your report">
        {saved.length > 0 && <ul className="mb-4 space-y-2">{saved.map((s) => <li key={s.reference}><button type="button" className="btn btn-secondary w-full justify-between"
          onClick={() => { setReference(s.reference); setToken(s.token); load(s.reference, s.token); }}><span className="notranslate">{s.label}</span><span className="font-mono">{s.reference}</span></button></li>)}</ul>}
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <Field label="Reference"><input className="field font-mono" required value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <Field label="Private code"><input className="field font-mono" required autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
          {error && <Notice kind="error">{error}</Notice>}
          <button className="btn btn-primary" disabled={busy}>Check</button></form></Card>
      {status && <Card title={status.name ?? 'Your report'} aside={STATES[status.status]}><div className="space-y-3 text-sm">
        <p>Reported {dateTime(status.created_at)}.</p>
        {status.being_reviewed > 0 && status.status === 'open' && <Notice>The team is checking {status.being_reviewed} possible {status.being_reviewed === 1 ? 'match' : 'matches'}.</Notice>}
        {status.confirmed_sightings.map((s, i) => <Notice key={i} kind="success"><b>Confirmed {s.source === 'report' ? 'match with another report' : 'on camera'}</b><br />{s.place ?? 'Place not recorded'} · {dateTime(s.seen_at ?? s.reviewed_at)}
          {s.lat !== null && <><br /><a className="underline" href={`/map?to=${s.lat},${s.lon}&name=${encodeURIComponent(s.place ?? 'Sighting')}`}>Show on the map</a></>}</Notice>)}
        {status.confirmed_sightings.length === 0 && status.being_reviewed === 0 && status.status === 'open' && <p>No match yet. New reports and footage are checked as they arrive.</p>}
        {status.status === 'open' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={withdraw}>Withdraw report</button>}</div></Card>}
    </div>);
}
