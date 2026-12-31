import { CheckCheck, Hand, MapPinned, Stethoscope, Undo2, UserPlus, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Map, { Pin, type Point } from '../components/map/Map';
import { Badge, Button, Dialog, Empty, Field, Loading, Notice, Page, Select, Stat, Tabs, Textarea, useFeedback } from '../components/ui';
import { api, mediaUrl, type Incident } from '../lib/api';
import { cn } from '../lib/cn';
import { dateTime, timeAgo } from '../lib/format';
import { useAction, useApi, useEvent } from '../lib/hooks';
import { INCIDENT_STATUS, ROLE_NAMES } from '../lib/labels';
import { useSession } from '../lib/session';

type View = 'mine' | 'open' | 'closed';

export default function Incidents() {
  const { user, can } = useSession();
  const event = useEvent();
  const manager = can('incidents.manage');
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<View>(manager ? 'open' : 'mine');
  const { data, error, reload } = useApi<Incident[]>(`/incidents?active=${view !== 'closed'}`, 15_000);
  const items = (data ?? []).filter((i) => (view === 'mine' ? i.mine : view === 'open' && !manager ? !i.mine : true));
  const selected = data?.find((i) => String(i.id) === params.get('id')) ?? null;
  const open = view === 'closed' ? [] : data ?? [];
  const pick = (id: number | null) => setParams(id ? { id: String(id) } : {}, { replace: true });
  return (
    <Page title={manager ? 'Problems' : 'My tasks'} lead={manager ? 'Reports from the ground. Check them, give them to someone and follow them to the end.' : 'Problems you can solve nearby. Take one, fix it, and mark it as solved.'}>
      {manager && view !== 'closed' && <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Waiting to be checked" value={open.filter((i) => i.status === 'new').length} />
        <Stat label="Checked, not assigned" value={open.filter((i) => i.status === 'verified').length} />
        <Stat label="Being handled" value={open.filter((i) => i.status === 'in_progress').length} />
        <Stat label="Urgent" value={open.filter((i) => i.priority === 'urgent').length} /></div>}
      <Tabs value={view} onChange={(next) => { setView(next); pick(null); }}
        tabs={manager ? [['open', 'Open'], ['mine', 'Assigned to me'], ['closed', 'Closed']] : [['mine', 'My tasks', data?.filter((i) => i.mine).length], ['open', 'Free to take'], ['closed', 'Done']]}>
        {error && <Notice kind="error">{error}</Notice>}
        {!data && !error && <Loading />}
        {data && items.length === 0 && <Empty icon={Wrench}>{view === 'mine' ? <>Nothing is assigned to <span className="notranslate">{user?.name}</span>. {!manager && 'Look under Free to take.'}</> : 'Nothing here right now.'}</Empty>}
        {items.length > 0 && <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_26rem]">
          <ul className="space-y-3">{items.map((item) => (
            <li key={item.id}><button type="button" onClick={() => pick(item.id)}
              className={cn('flex w-full gap-4 rounded-2xl border bg-surface p-4 text-left shadow-card hover:border-brand', item.priority === 'urgent' && view !== 'closed' ? 'border-danger' : 'border-line')}>
              {item.photo && <img src={mediaUrl(item.photo)} alt="" loading="lazy" className="size-20 shrink-0 rounded-xl object-cover" />}
              <span className="min-w-0 flex-1 text-sm">
                <span className="flex flex-wrap items-center gap-2"><b className="font-display text-lg leading-tight">{item.title}</b>{item.priority === 'urgent' && <Badge tone="danger">Urgent</Badge>}<Badge tone={INCIDENT_STATUS[item.status][1]}>{INCIDENT_STATUS[item.status][0]}</Badge></span>
                <span className="notranslate mt-1 line-clamp-2 block">{item.description}</span>
                <span className="notranslate mt-1 block text-muted">{item.place && `${item.place} · `}{timeAgo(item.created_at)}{item.assignee && ` · ${item.assignee}`}</span></span>
            </button></li>))}</ul>
          <Map center={[event.lat, event.lon]} fit={items.map((i): Point => [i.lat, i.lon])} className="h-[26rem] lg:sticky lg:top-20">
            {items.map((i) => <Pin key={i.id} at={[i.lat, i.lon]} text="!" color={i.priority === 'urgent' ? '#b9252b' : '#0b5a73'}><b>{i.title}</b><br />{i.place}</Pin>)}</Map>
        </div>}
      </Tabs>
      {selected && <Detail key={selected.id} item={selected} manager={manager} onClose={() => pick(null)} onChange={reload} />}
    </Page>);
}

function Detail({ item, manager, onClose, onChange }: { item: Incident; manager: boolean; onClose: () => void; onChange: () => void }) {
  const { user, can } = useSession();
  const { toast } = useFeedback();
  const people = useApi<{ id: number; name: string; role: keyof typeof ROLE_NAMES; busy_with: number }[]>(manager ? '/incidents/assignees' : null).data ?? [];
  const [person, setPerson] = useState(item.assigned_to ? String(item.assigned_to) : '');
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  const open = !['resolved', 'dismissed'].includes(item.status);
  const send = (json: object, said: string, close = false) => void run(async () => {
    await api(`/incidents/${item.id}`, { method: 'PATCH', json: { ...json, note: note.trim() || null } });
    toast(said);
    setNote('');
    onChange();
    if (close) onClose();
  });
  return (
    <Dialog open onOpenChange={onClose} title={item.title} wide description={`${item.reference} · reported ${dateTime(item.created_at)}`}>
      <div className="space-y-5 text-sm">
        <div className="flex flex-wrap gap-2"><Badge tone={INCIDENT_STATUS[item.status][1]}>{INCIDENT_STATUS[item.status][0]}</Badge>{item.priority === 'urgent' && <Badge tone="danger">Urgent</Badge>}</div>
        <p className="notranslate text-base">{item.description}</p>
        {item.photo && <a href={mediaUrl(item.photo)} target="_blank" rel="noreferrer"><img src={mediaUrl(item.photo)} alt="Photo sent with the report" className="max-h-72 rounded-xl" /></a>}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="notranslate">{item.place}</span><Link className="link inline-flex items-center gap-1" to={`/map?to=${item.lat},${item.lon}&name=${encodeURIComponent(item.place ?? item.title)}`}><MapPinned size={15} aria-hidden /> Directions</Link>{item.phone && <a className="link" href={`tel:${item.phone}`}>{item.phone}</a>}</p>
        <ol className="space-y-2 border-l-2 border-line pl-4">{item.history.map((step, i) => <li key={i}><b className="font-semibold">{INCIDENT_STATUS[step.status][0]}</b> <span className="notranslate text-muted">{dateTime(step.at)}{step.by && ` · ${step.by}`}</span>{step.note && <span className="notranslate block">{step.note}</span>}</li>)}</ol>
        {open && (manager || item.mine || !item.assigned_to) && <Field label="Note (optional)" hint="Seen by staff only."><Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {error && <Notice kind="error">{error}</Notice>}
        {manager && open && <div className="flex flex-wrap items-end gap-2 rounded-xl bg-sunken p-4">
          <div className="min-w-56 flex-1"><Field label="Give this to"><Select value={person} onChange={(e) => setPerson(e.target.value)}
            options={[['', 'Choose a person'], ...people.map((p) => [String(p.id), `${p.name}, ${ROLE_NAMES[p.role].toLowerCase()}${p.busy_with ? `, has ${p.busy_with}` : ''}`] as const)]} /></Field></div>
          <Button busy={busy} disabled={!person || person === String(item.assigned_to)} onClick={() => send({ assigned_to: Number(person) }, 'Assigned')}><UserPlus size={16} aria-hidden /> Assign</Button></div>}
        <div className="flex flex-wrap gap-2">
          {manager && item.status === 'new' && <Button variant="secondary" disabled={busy} onClick={() => send({ status: 'verified' }, 'Marked as checked')}><CheckCheck size={16} aria-hidden /> It is real</Button>}
          {open && can('cases.view') && <Button asChild variant="secondary"><Link to={`/doctor?${new URLSearchParams({ at: `${item.lat},${item.lon}`, place: item.place ?? '', details: item.description.slice(0, 250) })}`}><Stethoscope size={16} aria-hidden /> Someone is hurt: call a doctor</Link></Button>}
          {!item.assigned_to && item.status === 'verified' && !manager && <Button busy={busy} onClick={() => send({ assigned_to: user!.id }, 'The task is yours')}><Hand size={16} aria-hidden /> I will do this</Button>}
          {open && (item.mine || (manager && item.status !== 'new')) && <Button variant={item.mine ? 'primary' : 'secondary'} disabled={busy} onClick={() => send({ status: 'resolved' }, 'Marked as solved', true)}><CheckCheck size={16} aria-hidden /> Solved</Button>}
          {open && item.mine && <Button variant="ghost" disabled={busy} onClick={() => send({ assigned_to: null }, 'Given back', true)}><Undo2 size={16} aria-hidden /> Give back</Button>}
          {manager && open && <Button variant="ghost" disabled={busy} onClick={() => send({ priority: item.priority === 'urgent' ? 'normal' : 'urgent' }, 'Priority changed')}>{item.priority === 'urgent' ? 'Not urgent' : 'Make urgent'}</Button>}
          {manager && open && <Button variant="ghost" disabled={busy} onClick={() => send({ status: 'dismissed' }, 'Closed without action', true)}>Close without action</Button>}
          {manager && !open && <Button variant="secondary" disabled={busy} onClick={() => send({ status: 'verified' }, 'Opened again', true)}>Open again</Button>}
        </div>
      </div>
    </Dialog>);
}
