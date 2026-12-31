import { ArrowLeft, Check, Eye, Undo2, UserRoundSearch, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, mediaUrl, type Sighting } from '../lib/api';
import { cn } from '../lib/cn';
import { clock, dateTime, timeAgo } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { CASE_STATUS } from '../lib/labels';
import { useSession } from '../lib/session';
import PlacePicker, { type Picked } from './forms/PlacePicker';
import { Badge, Button, Card, Dialog, Empty, Facts, Field, Input, Loading, Notice, Select, Textarea, useFeedback } from './ui';

interface Row {
  id: number; reference: string; kind: 'missing' | 'found'; status: string; name: string | null; age: number | null;
  gender: string | null; place: string | null; clothing: string | null; created_at: string; photo: string | null; pending: number;
}
interface Detail extends Row {
  description: string | null; languages: string | null; seen_at: string | null; contact_name?: string; contact_phone?: string;
  staff_notes?: string | null; photos: { id: number; path: string; quality: string }[]; sightings: Sighting[];
}
const kindName = (kind: string) => (kind === 'missing' ? 'Missing' : 'Found');

const Photo = ({ name, className }: { name: string | null | undefined; className?: string }) => name
  ? <img src={mediaUrl(name)} alt="" loading="lazy" className={cn('size-24 shrink-0 rounded-xl bg-sunken object-cover', className)} />
  : <div className={cn('grid size-24 shrink-0 place-items-center rounded-xl bg-sunken text-center text-xs text-muted', className)}>No photo</div>;

export default function CaseReview() {
  const [params, setParams] = useSearchParams();
  const id = params.get('case');
  return id ? <CaseDetail key={id} id={id} open={(next) => setParams({ tab: 'review', ...(next && { case: String(next) }) })} />
    : <CaseList open={(next) => setParams({ tab: 'review', case: String(next) })} />;
}

function CaseList({ open }: { open: (id: number) => void }) {
  const reviewer = useSession().can('cases.review');
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const { data, error } = useApi<Row[]>(`/lost-found/cases?status=${status}${kind && `&kind=${kind}`}&q=${encodeURIComponent(text)}`, 20_000);
  return (
    <>
      <div className="mb-5 flex flex-wrap gap-3">
        <Input type="search" className="max-w-xs" aria-label="Search reports" placeholder="Name, reference, place, clothing" value={text} onChange={(e) => setText(e.target.value)} />
        {reviewer && <Select className="w-auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[['open', 'Open'], ['closed', 'Closed'], ['all', 'All']]} />}
        <Select className="w-auto" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} options={[['', 'Missing and found'], ['missing', 'Missing'], ['found', 'Found']]} />
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {!data && !error && <Loading />}
      {data?.length === 0 && <Empty icon={UserRoundSearch}>No reports match.</Empty>}
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{data?.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => open(c.id)} className="notranslate flex w-full gap-4 rounded-2xl border border-line bg-surface p-3 text-left shadow-card hover:border-brand">
            <Photo name={c.photo} />
            <span className="min-w-0 flex-1 text-sm"><b className="block font-display text-lg leading-tight">{c.name ?? 'Name unknown'}{c.age !== null && `, ${c.age}`}</b>
              <span className="block text-muted">{kindName(c.kind)} · {c.reference} · {timeAgo(c.created_at)}</span>
              {c.place && <span className="block truncate">{c.place}</span>}{c.clothing && <span className="block truncate text-muted">{c.clothing}</span>}
              <span className="mt-1.5 flex gap-1.5">{c.pending > 0 && <Badge tone="danger">{c.pending} to check</Badge>}{c.status !== 'open' && <Badge tone={CASE_STATUS[c.status]?.[1]}>{CASE_STATUS[c.status]?.[0] ?? c.status}</Badge>}</span></span>
          </button>
        </li>))}</ul>
    </>);
}

function CaseDetail({ id, open }: { id: string; open: (id: number | null) => void }) {
  const reviewer = useSession().can('cases.review');
  const loaded = useApi<Detail>(`/lost-found/cases/${id}`);
  const [changed, setChanged] = useState<Detail | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [seeing, setSeeing] = useState(false);
  const { busy, error, run } = useAction();
  const { confirm, toast } = useFeedback();
  const item = changed ?? loaded.data;
  if (!item) return loaded.error ? <Notice kind="error">{loaded.error}</Notice> : <Loading />;
  const update = (json: object, said: string) => void run(async () => { setChanged(await api(`/lost-found/cases/${id}`, { method: 'PATCH', json })); toast(said); });
  const review = (sighting: Sighting, status: Sighting['status']) => void run(async () => {
    await api(`/lost-found/sightings/${sighting.id}`, { method: 'PATCH', json: { status } });
    setChanged(await api(`/lost-found/cases/${id}`));
  });
  const reunite = async () => {
    if (await confirm({ title: 'Mark as reunited?', text: 'The search stops, and a confirmed matching report closes too.', action: 'Reunited' })) update({ status: 'reunited' }, 'Marked as reunited');
  };
  const close = async () => {
    if (await confirm({ title: 'Close without a reunion?', text: 'The search stops. You can reopen it while the photos are kept, for 7 days.', action: 'Close report' })) update({ status: 'closed' }, 'Report closed');
  };
  const [status, tone] = CASE_STATUS[item.status] ?? [item.status, 'neutral'];
  return (
    <div className="space-y-5">
      <Button variant="ghost" className="-ml-3" onClick={() => open(null)}><ArrowLeft size={16} aria-hidden /> All reports</Button>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[23rem_1fr]">
        <Card title={<span className="notranslate">{item.name ?? 'Name unknown'}{item.age !== null && `, ${item.age}`}</span>} aside={<Badge tone={tone}>{status}</Badge>}>
          <div className="mb-4 flex flex-wrap gap-2">{item.photos.length ? item.photos.map((p) => <Photo key={p.id} name={p.path} className="size-28" />) : <Photo name={null} />}</div>
          <Facts items={[['Kind', kindName(item.kind)], ['Reference', item.reference], ['Gender', item.gender], ['Clothing', item.clothing], ['Languages', item.languages], ['Place', item.place],
            ['Seen', item.seen_at && dateTime(item.seen_at)], ['Details', item.description], ['Reported by', item.contact_name],
            ['Phone', item.contact_phone && <a className="link" href={`tel:${item.contact_phone}`}>{item.contact_phone}</a>]]} />
          {!reviewer && <p className="mt-4 text-xs text-muted">Contact details are shown to the control room only.</p>}
          {item.status === 'open' && <Button className="mt-4 w-full" variant={reviewer ? 'secondary' : 'primary'} onClick={() => setSeeing(true)}><Eye size={17} aria-hidden /> I have seen this person</Button>}
          {reviewer && <>
            <div className="mt-4 space-y-2"><Field label="Staff notes"><Textarea className="notranslate" rows={3} maxLength={2000} value={notes ?? item.staff_notes ?? ''} onChange={(e) => setNotes(e.target.value)} /></Field>
              <Button variant="secondary" size="sm" disabled={busy || notes === null || notes === (item.staff_notes ?? '')} onClick={() => update({ staff_notes: notes }, 'Notes saved')}>Save notes</Button></div>
            <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">{item.status === 'open' ? <>
              <Button disabled={busy} onClick={() => void reunite()}>Reunited</Button><Button variant="secondary" disabled={busy} onClick={() => void close()}>Close</Button></>
              : item.photos.length > 0 && <Button variant="secondary" disabled={busy} onClick={() => update({ status: 'open' }, 'Search started again')}>Reopen</Button>}</div></>}
        </Card>
        {reviewer ? <div className="space-y-4">
          <div><h2 className="text-2xl">Possible matches</h2><p className="text-sm text-muted">The similarity score is a hint, not proof. Compare the faces, clothing and place yourself before confirming.</p></div>
          {item.sightings.length === 0 && <Empty icon={UserRoundSearch}>No matches yet. New reports, uploads and cameras are compared automatically.</Empty>}
          {item.sightings.map((s) => <Match key={s.id} item={item} sighting={s} busy={busy} review={review} open={open} />)}</div>
          : <Notice>If you think you have found this person, stay with them if it is safe and press “I have seen this person”. The control room contacts the family.</Notice>}
      </div>
      <SeenDialog id={id} open={seeing} onClose={(sent) => { setSeeing(false); if (sent) loaded.reload(); }} />
    </div>);
}

function SeenDialog({ id, open, onClose }: { id: string; open: boolean; onClose: (sent: boolean) => void }) {
  const [place, setPlace] = useState<Picked | null>(null);
  const { busy, error, run } = useAction();
  const { toast } = useFeedback();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(async () => {
      await api(`/lost-found/cases/${id}/tips`, { json: { place: form.get('place') || place?.name, lat: place?.at[0], lon: place?.at[1], note: form.get('note') || null } });
      toast('Sent to the control room');
      onClose(true);
    });
  };
  return (
    <Dialog open={open} onOpenChange={() => onClose(false)} title="Where did you see them?" wide>
      <form className="space-y-4" onSubmit={submit}>
        <PlacePicker label="Place" value={place} onChange={setPlace} />
        <Field label="Describe the place"><Input name="place" required={!place} maxLength={120} placeholder="For example, tea stall at gate 4" /></Field>
        <Field label="What did you notice? (optional)"><Textarea name="note" rows={2} maxLength={300} /></Field>
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" busy={busy}>Send to the control room</Button>
      </form>
    </Dialog>);
}

function Match({ item, sighting: s, busy, review, open }: { item: Detail; sighting: Sighting; busy: boolean; review: (s: Sighting, status: Sighting['status']) => void; open: (id: number) => void }) {
  const tip = Boolean(s.reported_by), report = s.source === 'report' && !tip;
  const when = s.seen_at ? dateTime(s.seen_at) : s.start_seconds !== null ? `at ${clock(s.start_seconds)} in the video` : timeAgo(s.created_at);
  const title = tip ? `Seen by ${s.reported_by}` : report ? `Report ${s.other_reference}` : s.source === 'camera' ? `Camera ${s.camera_name ?? ''}` : 'Uploaded footage';
  return (
    <Card title={title} aside={tip ? <Badge tone="info">Seen in person</Badge> : <span className="flex items-center gap-2"><Badge tone={s.strength === 'strong' ? 'good' : 'warn'}>{s.strength === 'strong' ? 'Strong match' : 'Possible match'}</Badge> Similarity {Math.round(s.score * 100)}</span>}>
      <div className="flex flex-wrap gap-4"><Photo name={item.photos[0]?.path} className="size-32" />{!tip && <Photo name={report ? s.other_photo : s.face} className="size-32" />}
        <div className="notranslate min-w-40 flex-1 space-y-1 text-sm"><p className="font-semibold">{s.place ?? 'Place not recorded'}</p><p>{when}</p>{s.note && <p>{s.note}</p>}{!report && !tip && <p>Seen in {s.frames} {s.frames === 1 ? 'frame' : 'frames'}</p>}
          {report && <><p>{s.other_name ?? 'Name unknown'}</p><p>{s.other_contact} · <a className="link" href={`tel:${s.other_phone}`}>{s.other_phone}</a></p><button type="button" className="link" onClick={() => open(s.other_id!)}>Open report</button></>}</div></div>
      {s.snapshot && <details className="mt-3 text-sm"><summary className="font-medium">Full frame</summary><img src={mediaUrl(s.snapshot)} alt="Frame with the matched face marked" loading="lazy" className="mt-2 max-h-96 rounded-xl" /></details>}
      <div className="mt-4 flex flex-wrap items-center gap-2">{s.status === 'pending' ? <>
        <Button disabled={busy} onClick={() => review(s, 'confirmed')}><Check size={16} aria-hidden /> Same person</Button>
        <Button variant="secondary" disabled={busy} onClick={() => review(s, 'rejected')}><X size={16} aria-hidden /> Not them</Button></>
        : <><Badge tone={s.status === 'confirmed' ? 'good' : 'neutral'}>{s.status === 'confirmed' ? 'Confirmed' : 'Rejected'}</Badge><Button variant="ghost" size="sm" disabled={busy} onClick={() => review(s, 'pending')}><Undo2 size={16} aria-hidden /> Undo</Button></>}</div>
    </Card>);
}
