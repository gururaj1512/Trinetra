import { Accessibility, ArrowRight, BookmarkCheck, CircleHelp, Construction, Droplets, Flame, PackageSearch, Send, ShieldAlert, Trash2, Users, Zap } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import PlacePicker, { type Picked } from '../components/forms/PlacePicker';
import { IncidentStatusDialog } from '../components/IncidentStatus';
import { Badge, Button, Card, Field, Input, Notice, Page, Textarea } from '../components/ui';
import { api, type MySpace } from '../lib/api';
import { cn } from '../lib/cn';
import { timeAgo } from '../lib/format';
import { useAction, useApi, useStored } from '../lib/hooks';
import { INCIDENT_KINDS, INCIDENT_STATUS, incidentName } from '../lib/labels';
import { useSession } from '../lib/session';

const ICONS = {
  crowding: Users, blocked_path: Construction, water: Droplets, sanitation: Trash2, electrical: Zap, unattended_item: PackageSearch,
  fire_risk: Flame, harassment: ShieldAlert, other: CircleHelp,
};
interface Saved { reference: string; token: string; kind: string }

export default function ReportProblem() {
  const { user } = useSession();
  const [saved, setSaved] = useStored<Saved[]>('problem-reports', []);
  const [kind, setKind] = useState<string | null>(null);
  const [place, setPlace] = useState<Picked | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [shown, setShown] = useState<{ reference: string; token?: string } | null>(null);
  const mine = useApi<MySpace>(user ? '/me' : null);
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!kind || !place) return;
    const form = new FormData(e.currentTarget);
    if (!(form.get('photo') as File | null)?.size) form.delete('photo');
    form.set('kind', kind);
    form.set('lat', String(place.at[0]));
    form.set('lon', String(place.at[1]));
    if (!form.get('place')) form.set('place', place.name.slice(0, 120));
    void run(async () => {
      const created = await api<{ reference: string; token: string }>('/incidents', { form });
      if (!user) setSaved([{ ...created, kind }, ...saved].slice(0, 10));
      setDone(created.reference);
      setKind(null);
      setPlace(null);
      mine.reload();
      window.scrollTo({ top: 0 });
    });
  };
  const list = user ? (mine.data?.incidents ?? []).map((i) => ({ ...i, token: undefined })) : saved.map((s) => ({ ...s, status: null, created_at: null }));
  const danger = kind && ['crowding', 'electrical', 'fire_risk', 'harassment', 'unattended_item'].includes(kind);
  return (
    <Page title="Report a problem" lead="Tell the control room what is wrong and where. Someone checks it, sends a volunteer, and you can follow what happens.">
      {done && <Notice kind="success" className="mb-6"><b>Thank you. Report {done} was sent.</b> {user ? <>You get a notice when it is handled. It is also in <Link to="/account" className="underline">My space</Link>.</> : 'You can follow it in the list on this page.'}</Notice>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_21rem]">
        <form onSubmit={submit} className="space-y-6">
          <Card title="What is wrong?">
            <div role="radiogroup" aria-label="Kind of problem" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {INCIDENT_KINDS.map(([id, name]) => {
                const Icon = ICONS[id];
                return (
                  <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)}
                    className={cn('flex items-center gap-2.5 rounded-xl border p-3 text-left text-sm font-medium', kind === id ? 'border-brand bg-brand-soft text-brand ring-1 ring-brand' : 'border-line hover:bg-sunken')}>
                    <Icon size={20} className="shrink-0" aria-hidden /> {name}</button>);
              })}
            </div>
            {danger && <Notice kind="warning" className="mt-4">If anyone is in danger right now, call <a href="tel:112" className="font-semibold underline">112</a> or send an <Link to="/sos" className="font-semibold underline">SOS</Link> first.</Notice>}
          </Card>
          <Card title="Where and what exactly?"><div className="space-y-4">
            <PlacePicker label="Place" value={place} onChange={setPlace} />
            <Field label="Describe the place (optional)"><Input name="place" maxLength={120} placeholder="For example, behind the Sector 4 toilets" /></Field>
            <Field label="What do you see?"><Textarea name="description" rows={3} required minLength={3} maxLength={500} /></Field>
            <Field label="Photo (optional)" hint="Location data inside the photo is removed. Please do not show faces."><Input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></Field>
            <Field label="Phone (optional)" hint="Only for questions about this report. Seen by the control room."><Input name="phone" type="tel" maxLength={25} pattern="[0-9+\(\)\-\s]+" defaultValue={user?.phone ?? ''} /></Field>
            {error && <Notice kind="error">{error}</Notice>}
            <Button type="submit" size="lg" busy={busy} disabled={!kind || !place}><Send size={17} aria-hidden /> Send report</Button>
            {(!kind || !place) && <p className="text-sm text-muted">Choose a problem and a place to continue.</p>}</div></Card>
        </form>
        <Card title="Your reports" icon={BookmarkCheck}>
          {list.length === 0 ? <p className="text-sm text-muted">Reports you send appear here, with their progress.</p>
            : <ul className="divide-y divide-line">{list.map((item) => (
                <li key={item.reference}><button type="button" onClick={() => setShown(item)} className="flex w-full items-center gap-2 py-2.5 text-left text-sm">
                  <span className="flex-1"><b className="font-semibold">{incidentName(item.kind)}</b><span className="block text-muted">{item.reference}{item.created_at && ` · ${timeAgo(item.created_at)}`}</span></span>
                  {item.status ? <Badge tone={INCIDENT_STATUS[item.status][1]}>{INCIDENT_STATUS[item.status][0]}</Badge> : <ArrowRight size={16} aria-label="Show progress" />}</button></li>))}</ul>}
          <p className="mt-4 flex gap-2 border-t border-line pt-4 text-xs text-muted"><Accessibility size={16} className="shrink-0" aria-hidden /> Checked problems that affect paths, water and toilets are shown on the map for everyone. Reports about people stay private.</p>
        </Card>
      </div>
      {shown && <IncidentStatusDialog reference={shown.reference} token={shown.token} onClose={() => setShown(null)} />}
    </Page>);
}
