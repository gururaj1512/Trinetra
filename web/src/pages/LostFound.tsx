import { ArrowRight, BookmarkCheck, Search, UserRoundSearch } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CaseReview from '../components/CaseReview';
import { CaseStatus, type CaseProgress } from '../components/CaseStatus';
import PhotoInput, { type Photo } from '../components/forms/PhotoInput';
import PlacePicker, { type Picked } from '../components/forms/PlacePicker';
import { Button, Card, Checkbox, Facts, Field, Input, Notice, Page, Select, Tabs, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAction, useStored } from '../lib/hooks';
import { useSession } from '../lib/session';

type Tab = 'missing' | 'found' | 'track' | 'review';
interface Saved { reference: string; token: string; label: string }

export default function LostFound() {
  const { user, can } = useSession();
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useStored<Saved[]>('lost-found-reports', []);
  const staff = can('cases.view');
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested ?? (params.has('case') ? 'review' : 'missing');
  return (
    <Page title="Lost & Found" lead="Photos are compared with other reports and with camera footage. A person on the team checks every match before anyone is contacted.">
      <Tabs value={tab} onChange={(next) => setParams({ tab: next })}
        tabs={[...(staff ? [['review', 'Search reports'] as const] : []), ['missing', 'Someone is missing'], ['found', 'I found someone'], ['track', 'Check a report']]}>
        {tab === 'review' && (staff ? <CaseReview /> : <Notice>Sign in as a volunteer or as control room staff to search reports.</Notice>)}
        {(tab === 'missing' || tab === 'found') && <Report key={tab} kind={tab} onSaved={(s) => { if (!user) setSaved([s, ...saved].slice(0, 10)); }} />}
        {tab === 'track' && <Track saved={saved} signedIn={Boolean(user)} forget={(reference) => setSaved(saved.filter((s) => s.reference !== reference))} />}
      </Tabs>
    </Page>);
}

interface Created { reference: string; token: string; warnings: string[]; possible_matches: number }

function Report({ kind, onSaved }: { kind: 'missing' | 'found'; onSaved: (saved: Saved) => void }) {
  const missing = kind === 'missing';
  const { user } = useSession();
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
    <Card title="Report received" icon={BookmarkCheck} className="max-w-2xl"><div className="space-y-4">
      <Notice kind="success">{done.possible_matches > 0 ? 'There is a possible match already. The team will check it and call you.' : 'The search has started. The team will call you if someone is found.'}</Notice>
      {done.warnings.map((w) => <Notice key={w} kind="warning">{w}</Notice>)}
      {user ? <p className="text-sm">The report is in <Link to="/account" className="link">My space</Link>, and you get a notice when a match is confirmed.</p>
        : <p className="text-sm">Keep these to check the report from another phone. They are also saved in this browser.</p>}
      <div className="rounded-xl bg-sunken p-4"><Facts items={[['Reference', <b className="font-mono">{done.reference}</b>], ...(user ? [] : [['Private code', <b className="font-mono break-all">{done.token}</b>] as [string, ReactNode]])]} /></div>
    </div></Card>);
  return (
    <form onSubmit={submit} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card title={missing ? 'Photos of the missing person' : 'Photos of the person you found'}><div className="space-y-4">
        {missing && <Notice kind="warning">For a missing child, also call <a className="font-semibold underline" href="tel:1098">1098</a> or <a className="font-semibold underline" href="tel:112">112</a> now.</Notice>}
        <p className="text-sm text-muted">Use up to 4 recent photos with the face looking at the camera. Different angles improve the search.</p>
        <PhotoInput photos={photos} onChange={setPhotos} />
        <PlacePicker label={missing ? 'Where were they last seen?' : 'Where is the person now?'} value={place} onChange={setPlace} />
        <Field label="Describe the place (optional)"><Input name="place" maxLength={120} placeholder="For example, near Sector 4 gate" /></Field></div></Card>
      <Card title="Details"><div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={missing ? 'Their name' : 'Their name, if known'}><Input name="name" required={missing} maxLength={120} /></Field>
          <Field label={missing ? 'Age' : 'Approximate age'}><Input name="age" type="number" min={0} max={120} /></Field>
          <Field label="Gender"><Select name="gender" options={[['', 'Not given'], ['Female', 'Female'], ['Male', 'Male'], ['Other', 'Other']]} /></Field>
          <Field label="Languages they speak"><Input name="languages" maxLength={120} /></Field></div>
        <Field label="Clothing"><Input name="clothing" maxLength={500} placeholder="Colours and type" /></Field>
        <Field label="Anything else that helps"><Textarea name="description" rows={3} maxLength={500} placeholder="Height, marks, medical needs" /></Field>
        <Field label={missing ? 'Last seen at' : 'Found at'}><Input name="seen_at" type="datetime-local" /></Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Your name"><Input name="contact_name" required maxLength={120} autoComplete="name" defaultValue={user?.name} /></Field>
          <Field label="Your phone"><Input name="contact_phone" type="tel" required minLength={5} maxLength={25} pattern="[0-9+\(\)\-\s]+" autoComplete="tel" defaultValue={user?.phone ?? ''} /></Field></div>
        <Checkbox required label="I agree that these photos and details are used for this search. They are deleted 7 days after the case closes, or at once if I withdraw the report." />
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" size="lg" className="w-full" busy={busy} disabled={usable.length === 0}><Search size={17} aria-hidden /> {busy ? 'Sending' : 'Send report and search'}</Button>
        {usable.length === 0 && <p className="text-sm text-muted">Add a photo with a clear face to continue.</p>}</div></Card>
    </form>);
}

function Track({ saved, signedIn, forget }: { saved: Saved[]; signedIn: boolean; forget: (reference: string) => void }) {
  const [reference, setReference] = useState(saved[0]?.reference ?? '');
  const [token, setToken] = useState(saved[0]?.token ?? '');
  const [status, setStatus] = useState<CaseProgress | null>(null);
  const { busy, error, run } = useAction();
  const load = (ref = reference, code = token) => void run(async () => {
    setStatus(null);
    setStatus(await api(`/lost-found/track/${encodeURIComponent(ref.trim())}`, { headers: { 'X-Case-Token': code.trim() } }));
  });
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card title="Find your report" icon={UserRoundSearch}>
        {signedIn && <Notice className="mb-4">Reports made with your account are in <Link to="/account" className="font-semibold underline">My space</Link>. Use this form for a report made without it.</Notice>}
        {saved.length > 0 && <ul className="mb-4 space-y-2">{saved.map((s) => <li key={s.reference}>
          <Button variant="secondary" className="w-full" onClick={() => { setReference(s.reference); setToken(s.token); load(s.reference, s.token); }}>
            <span className="notranslate truncate">{s.label}</span><span className="ml-auto font-mono">{s.reference}</span><ArrowRight size={15} aria-hidden /></Button></li>)}</ul>}
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <Field label="Reference"><Input className="font-mono" required value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <Field label="Private code"><Input className="font-mono" required autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" busy={busy}>Check</Button></form></Card>
      {status && <Card title={status.name ?? 'Your report'}><CaseStatus status={status} token={token.trim()} onWithdrawn={() => { forget(reference); setStatus(null); }} /></Card>}
    </div>);
}
