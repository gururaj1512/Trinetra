import { ArrowLeft, Check, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, mediaUrl, type Sighting } from '../lib/api';
import { clock, dateTime, timeAgo } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { Card, Empty, Field, Loading, Notice, Tag } from './ui';

interface Row {
  id: number; reference: string; kind: 'missing' | 'found'; status: string; name: string | null; age: number | null;
  gender: string | null; place: string | null; clothing: string | null; created_at: string; photo: string | null; pending: number;
}
interface Detail extends Row {
  description: string | null; languages: string | null; seen_at: string | null; contact_name: string; contact_phone: string;
  staff_notes: string | null; photos: { id: number; path: string; quality: string }[]; sightings: Sighting[];
}
const Photo = ({ name, size = 'size-24' }: { name: string | null | undefined; size?: string }) => name
  ? <img src={mediaUrl(name)} alt="" loading="lazy" className={`${size} shrink-0 rounded-lg bg-stone-100 object-cover`} />
  : <div className={`${size} grid shrink-0 place-items-center rounded-lg bg-stone-100 text-center text-xs text-stone-600`}>No photo</div>;

export default function CaseReview() {
  const [params, setParams] = useSearchParams();
  const id = params.get('case');
  return id ? <CaseDetail key={id} id={id} open={(next) => setParams({ tab: 'review', ...(next && { case: String(next) }) })} />
    : <CaseList open={(next) => setParams({ tab: 'review', case: String(next) })} />;
}

function CaseList({ open }: { open: (id: number) => void }) {
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const { data, error } = useApi<Row[]>(`/lost-found/cases?status=${status}${kind && `&kind=${kind}`}&q=${encodeURIComponent(text)}`, 20_000);
  return <>
    <div className="mb-4 flex flex-wrap gap-3">
      <input type="search" className="field max-w-xs" aria-label="Search reports" placeholder="Name, reference, place, clothing" value={text} onChange={(e) => setText(e.target.value)} />
      <select className="field max-w-36" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option></select>
      <select className="field max-w-40" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Missing and found</option><option value="missing">Missing</option><option value="found">Found</option></select></div>
    {error && <Notice kind="error">{error}</Notice>}
    {!data && !error && <Loading />}
    {data?.length === 0 && <Empty>No reports match.</Empty>}
    <ul className="grid gap-3 md:grid-cols-2">{data?.map((c) => <li key={c.id}>
      <button type="button" onClick={() => open(c.id)} className="notranslate flex w-full gap-4 rounded-xl border border-saffron-100 bg-white p-3 text-left shadow-sacred hover:border-saffron-400">
        <Photo name={c.photo} size="size-20" />
        <span className="min-w-0 flex-1 text-sm"><b className="block text-base">{c.name ?? 'Name unknown'}{c.age !== null && `, ${c.age}`}</b>
          <span className="block text-stone-600">{c.kind === 'missing' ? 'Missing' : 'Found'} · {c.reference} · {timeAgo(c.created_at)}</span>{c.place && <span className="block truncate">{c.place}</span>}
          {c.pending > 0 && <span className="mt-1 inline-block rounded-full bg-saffron-700 px-2 py-0.5 text-xs font-semibold text-white">{c.pending} to check</span>}
          {c.status !== 'open' && <Tag>{c.status}</Tag>}</span></button></li>)}</ul></>;
}

function CaseDetail({ id, open }: { id: string; open: (id: number | null) => void }) {
  const loaded = useApi<Detail>(`/lost-found/cases/${id}`);
  const [changed, setChanged] = useState<Detail | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const item = changed ?? loaded.data;
  if (!item) return loaded.error ? <Notice kind="error">{loaded.error}</Notice> : <Loading />;
  const update = (json: object) => void run(async () => setChanged(await api(`/lost-found/cases/${id}`, { method: 'PATCH', json })));
  const review = (sighting: Sighting, status: Sighting['status']) => void run(async () => {
    await api(`/lost-found/sightings/${sighting.id}`, { method: 'PATCH', json: { status } });
    setChanged(await api(`/lost-found/cases/${id}`));
  });
  const facts = [['Reference', item.reference], ['Gender', item.gender], ['Clothing', item.clothing], ['Languages', item.languages], ['Place', item.place],
    ['Seen', item.seen_at && dateTime(item.seen_at)], ['Details', item.description], ['Reported by', item.contact_name]];
  return <div className="space-y-6">
    <button type="button" className="btn btn-secondary" onClick={() => open(null)}><ArrowLeft size={16} aria-hidden /> All reports</button>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="grid items-start gap-6 lg:grid-cols-[22rem_1fr]">
      <Card title={<span className="notranslate">{item.name ?? 'Name unknown'}{item.age !== null && `, ${item.age}`}</span>} aside={`${item.kind === 'missing' ? 'Missing' : 'Found'} · ${item.status}`}>
        <div className="flex flex-wrap gap-2">{item.photos.map((p) => <Photo key={p.id} name={p.path} />)}{item.photos.length === 0 && <Photo name={null} />}</div>
        <dl className="notranslate mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-stone-600">{k}</dt><dd className="break-words">{v}</dd></div>)}
          <dt className="text-stone-600">Phone</dt><dd><a className="text-saffron-800 underline" href={`tel:${item.contact_phone}`}>{item.contact_phone}</a></dd></dl>
        <div className="mt-4 space-y-2"><Field label="Staff notes"><textarea className="field notranslate" rows={3} maxLength={2000} value={notes ?? item.staff_notes ?? ''} onChange={(e) => setNotes(e.target.value)} /></Field>
          <button type="button" className="btn btn-secondary" disabled={busy || notes === null || notes === (item.staff_notes ?? '')} onClick={() => update({ staff_notes: notes })}>Save notes</button></div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-100 pt-4">{item.status === 'open' ? <>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => confirm('Mark as reunited? The search stops, and a confirmed matching report closes too.') && update({ status: 'reunited' })}>Reunited</button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => confirm('Close this report without a reunion?') && update({ status: 'closed' })}>Close</button></>
          : item.photos.length > 0 && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => update({ status: 'open' })}>Reopen</button>}</div>
      </Card>
      <div className="space-y-4"><h2 className="text-lg font-semibold">Possible matches</h2>
        <p className="text-sm text-stone-600">The similarity score is a hint, not proof. Compare the faces, clothing and place yourself before confirming.</p>
        {item.sightings.length === 0 && <Empty>No matches yet. New reports, uploads and cameras are compared automatically.</Empty>}
        {item.sightings.map((s) => <Match key={s.id} item={item} sighting={s} busy={busy} review={review} open={open} />)}</div>
    </div></div>;
}

function Match({ item, sighting: s, busy, review, open }: { item: Detail; sighting: Sighting; busy: boolean; review: (s: Sighting, status: Sighting['status']) => void; open: (id: number) => void }) {
  const report = s.source === 'report';
  const when = s.seen_at ? dateTime(s.seen_at) : s.start_seconds !== null ? `at ${clock(s.start_seconds)} in the video` : timeAgo(s.created_at);
  return <Card title={report ? `Report ${s.other_reference}` : s.source === 'camera' ? `Camera ${s.camera_name ?? ''}` : 'Uploaded footage'}
    aside={<>{s.strength === 'strong' ? 'Strong match' : 'Possible match'} · similarity {Math.round(s.score * 100)}</>}>
    <div className="flex flex-wrap gap-4"><Photo name={item.photos[0]?.path} size="size-32" /><Photo name={report ? s.other_photo : s.face} size="size-32" />
      <div className="notranslate min-w-40 flex-1 space-y-1 text-sm"><p>{s.place ?? 'Place not recorded'}</p><p>{when}</p>{!report && <p>Seen in {s.frames} {s.frames === 1 ? 'frame' : 'frames'}</p>}
        {report && <><p>{s.other_name ?? 'Name unknown'}</p><p>{s.other_contact} · <a className="text-saffron-800 underline" href={`tel:${s.other_phone}`}>{s.other_phone}</a></p><button type="button" className="text-saffron-800 underline" onClick={() => open(s.other_id!)}>Open report</button></>}</div></div>
    {s.snapshot && <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Full frame</summary><img src={mediaUrl(s.snapshot)} alt="Frame with the matched face marked" loading="lazy" className="mt-2 max-h-96 rounded-lg" /></details>}
    <div className="mt-4 flex items-center gap-2">{s.status === 'pending' ? <>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => review(s, 'confirmed')}><Check size={16} aria-hidden /> Same person</button>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => review(s, 'rejected')}><X size={16} aria-hidden /> Not them</button></>
      : <><Tag>{s.status}</Tag><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => review(s, 'pending')}><Undo2 size={16} aria-hidden /> Undo</button></>}</div></Card>;
}
