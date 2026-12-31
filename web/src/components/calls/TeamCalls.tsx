import { Ambulance, BellRing, Check, MapPin, PhoneCall, PhoneIncoming, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { flashTitle, openCamera, prepareSound, reasonName, ring, useCall, useLine, type Call } from '../../lib/calls';
import { timeAgo } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import { ROLE_NAMES } from '../../lib/labels';
import { useSession } from '../../lib/session';
import { Badge, Button, Facts, Field, Notice, Textarea, useFeedback } from '../ui';
import PlacePicker, { type Picked } from '../forms/PlacePicker';
import CallScreen from './CallScreen';

interface Team { onDuty: number; free: number; connected: boolean; open: (reference: string) => void }
const Context = createContext<Team>({ onDuty: 0, free: 0, connected: false, open: () => {} });
export const useTeamCalls = () => use(Context);

const caller = (call: Call) => (call.caller_role && call.caller_role !== 'pilgrim' ? `${ROLE_NAMES[call.caller_role]} with a patient` : 'Pilgrim or visitor');

/** Rings this browser while a member of the medical team is on duty, on every page. */
export default function TeamCalls({ children }: { children: ReactNode }) {
  const { user, can } = useSession();
  const { toast } = useFeedback();
  const allowed = can('calls.answer');
  const [ringing, setRinging] = useState<Call[]>([]);
  const [counts, setCounts] = useState({ on_duty: 0, free: 0 });
  const [ignored, setIgnored] = useState<string[]>([]);
  // Kept for this tab, so that a reload returns to the call and other tabs stay out of it.
  const [current, setCurrent] = useState<string | null>(() => sessionStorage.getItem('doctor-call'));
  const { busy, run } = useAction();
  const line = useLine(allowed ? '/calls/team' : null, null, (message) => {
    if (message.type !== 'ringing') return;
    setRinging(message.calls as Call[]);
    setCounts(message as unknown as typeof counts);
  });
  const open = useCallback((reference: string | null) => {
    if (reference) sessionStorage.setItem('doctor-call', reference); else sessionStorage.removeItem('doctor-call');
    setCurrent(reference);
  }, []);
  const waiting = allowed && user?.on_duty && !current ? ringing.filter((call) => !ignored.includes(call.reference)) : [];
  const call = waiting.at(0);
  const reference = call?.reference;

  useEffect(() => {
    if (!allowed) return;
    window.addEventListener('pointerdown', prepareSound, { once: true });
    window.addEventListener('keydown', prepareSound, { once: true });
    return () => { window.removeEventListener('pointerdown', prepareSound); window.removeEventListener('keydown', prepareSound); };
  }, [allowed]);
  useEffect(() => {
    if (!reference) return;
    const quiet = ring('incoming'), restoreTitle = flashTitle();
    let shown: Notification | undefined;
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        shown = new Notification('Emergency video call', { body: 'Someone needs the medical team now.', tag: reference, requireInteraction: true });
        shown.onclick = () => window.focus();
      } catch { /* some phones allow this only from a service worker; the page still rings */ }
    }
    return () => { quiet(); shown?.close(); restoreTitle(); };
  }, [reference]);

  const answer = () => void run(async () => {
    try { await api(`/calls/${reference}/answer`, { method: 'POST' }); open(reference!); }
    catch (problem) { toast((problem as Error).message, 'error'); setIgnored((all) => [...all, reference!]); }
  });
  const value = useMemo(() => ({ onDuty: counts.on_duty, free: counts.free, connected: line.state === 'open', open }), [counts, line.state, open]);
  return (
    <Context value={value}>
      {children}
      {call && <Dialog.Root open>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content onEscapeKeyDown={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}
            className="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[92dvh] max-w-md -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-2xl">
            <div className="flex items-center gap-4">
              <span className="relative grid size-14 shrink-0 place-items-center rounded-full bg-danger text-white"><span className="absolute inset-0 animate-ping rounded-full bg-danger opacity-30" /><PhoneIncoming size={26} aria-hidden /></span>
              <div><Dialog.Title className="text-2xl leading-tight">Emergency video call</Dialog.Title>
                <Dialog.Description className="text-sm text-muted">{caller(call)}, {timeAgo(call.created_at)}</Dialog.Description></div>
            </div>
            <div className="my-5 space-y-3 rounded-xl bg-sunken p-4"><b className="block font-display text-xl leading-tight">{reasonName(call.reason)}</b>
              <Facts items={[['Name', call.name], ['Details', call.details], ['Place', call.place], ['Phone', call.phone]]} /></div>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" onClick={() => setIgnored([...ignored, call.reference])}><X size={18} aria-hidden /> Not now</Button>
              <Button size="lg" busy={busy} onClick={answer} autoFocus><PhoneCall size={18} aria-hidden /> Pick up</Button></div>
            <p className="mt-3 text-center text-xs text-muted">{waiting.length > 1 ? `${waiting.length - 1} more waiting. ` : ''}The first person to pick up takes the call. It keeps ringing for the others.</p>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>}
      {allowed && current && <DoctorCall key={current} reference={current} onClose={() => open(null)} />}
    </Context>);
}

function DoctorCall({ reference, onClose }: { reference: string; onClose: () => void }) {
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [media, setMedia] = useState<'asking' | 'ready' | string>('asking');
  const { call, remote, connected, together, line, over, replaceVideo } = useCall({ reference, token: null }, 'doctor', local, media !== 'asking');
  useEffect(() => {
    let mine: MediaStream | null = null, gone = false;
    openCamera('user').then((stream) => {
      if (gone) return stream.getTracks().forEach((t) => t.stop());
      mine = stream;
      setLocal(stream);
      setMedia('ready');
    }, (problem: Error) => { if (!gone) setMedia(problem.message); });
    return () => { gone = true; mine?.getTracks().forEach((t) => t.stop()); };
  }, []);
  useEffect(() => { if (over) local?.getTracks().forEach((t) => t.stop()); }, [over, local]);
  const closed = line === 'refused' || line === 'elsewhere';
  const newCamera = (stream: MediaStream) => { void replaceVideo(stream.getVideoTracks()[0]); setLocal(stream); };
  const panel = !call ? null : (
    <div className="space-y-5">
      {over && <Notice kind="success">{call.ended_by === 'connection' ? 'The connection was lost and did not come back. Call the person by phone.' : 'The call is over.'} Your advice stays with the caller.</Notice>}
      {media !== 'ready' && media !== 'asking' && <Notice kind="warning">The caller cannot see or hear you. {media}</Notice>}
      <div><h2 className="text-xl leading-tight">{reasonName(call.reason)}</h2><p className="mb-3 text-sm text-muted">{caller(call)} · {call.reference}</p>
        <Facts items={[['Name', call.name], ['Phone', <a className="link" href={`tel:${call.phone}`}>{call.phone}</a>], ['Details', call.details], ['Place', call.place],
          ['Map', call.lat !== null && <a className="link inline-flex items-center gap-1" target="_blank" rel="noreferrer" href={`/map?to=${call.lat},${call.lon}&name=${call.reference}`}><MapPin size={14} aria-hidden /> Show the place</a>]]} /></div>
      <SendAmbulance call={call} />
      <Advice call={call} />
      {over && <Button className="w-full" onClick={onClose}>Close</Button>}
    </div>);
  if (closed) return (
    <CallScreen title="Video call" note={line === 'elsewhere' ? 'This call is open in another window.' : 'This call is over.'} local={null} remote={null} connected={false} answeredAt={null} facing="user" onEnd={onClose} onNewCamera={() => {}} />);
  return (
    <CallScreen title={call?.name ?? 'Video call'} local={over ? null : local} remote={remote} connected={connected} answeredAt={call?.answered_at ?? null} facing="user"
      note={over ? 'The call is over' : line !== 'open' ? 'Connecting to Trinetra' : together ? 'Connecting the picture' : 'Waiting for the caller to come back'}
      onEnd={() => { if (over) onClose(); else void api(`/calls/${reference}/end`, { method: 'POST' }).catch(() => {}); }} onNewCamera={newCamera} panel={panel} />);
}

function SendAmbulance({ call }: { call: Call }) {
  const { busy, error, run } = useAction();
  const [place, setPlace] = useState<Picked | null>(null);
  if (call.sos_reference) return <Notice kind="success">Ambulance request <b>{call.sos_reference}</b> is on the <Link className="underline" to="/medical" target="_blank">medical desk</Link>. Choose the vehicle there.</Notice>;
  return (
    <div className="space-y-3">
      {call.lat === null && <PlacePicker label="Where is the patient?" value={place} onChange={setPlace} />}
      {error && <Notice kind="error">{error}</Notice>}
      <Button variant="danger" className="w-full" busy={busy} disabled={call.lat === null && !place}
        onClick={() => void run(() => api(`/calls/${call.reference}/sos`, { json: place ? { lat: place.at[0], lon: place.at[1] } : {} }))}><Ambulance size={18} aria-hidden /> Request an ambulance</Button>
    </div>);
}

export function Advice({ call, onSaved }: { call: Call; onSaved?: () => void }) {
  const [text, setText] = useState(call.advice ?? '');
  const { busy, error, run } = useAction();
  const saved = text.trim() === (call.advice ?? '');
  return (
    <div className="space-y-2">
      <Field label="Advice for the caller" hint="They see this during and after the call. Do not write a diagnosis you are not sure of.">
        <Textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: keep the leg still, drink water in small sips" /></Field>
      {error && <Notice kind="error">{error}</Notice>}
      <Button variant="secondary" size="sm" busy={busy} disabled={saved} onClick={() => void run(async () => { await api(`/calls/${call.reference}`, { method: 'PATCH', json: { advice: text } }); onSaved?.(); })}>
        {saved && text ? <><Check size={16} aria-hidden /> Sent</> : 'Send advice'}</Button>
    </div>);
}

/** The on-duty switch, for the top of the medical desk. */
export function DutySwitch() {
  const { user, setUser } = useSession();
  const { connected } = useTeamCalls();
  const { busy, run } = useAction();
  const { toast } = useFeedback();
  const [permission, setPermission] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));
  if (!user) return null;
  const set = () => void run(async () => {
    const { on_duty } = await api<{ on_duty: boolean }>('/calls/duty', { method: 'PUT', json: { on_duty: !user.on_duty } });
    setUser({ ...user, on_duty });
    toast(on_duty ? 'You are on duty. Video calls ring here.' : 'Video calls no longer ring here.');
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {user.on_duty && permission === 'default' && <Button variant="ghost" size="sm" onClick={() => void Notification.requestPermission().then(setPermission)}><BellRing size={16} aria-hidden /> Also show when this tab is hidden</Button>}
      <button type="button" role="switch" aria-checked={user.on_duty} disabled={busy} onClick={set} className="flex min-h-10 items-center gap-3 rounded-lg border border-line-strong bg-surface px-3.5 text-sm font-semibold hover:bg-sunken">
        <span className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${user.on_duty ? 'bg-brand' : 'bg-line-strong'}`}><span className={`size-4 rounded-full bg-white transition-transform ${user.on_duty ? 'translate-x-4' : ''}`} /></span>
        On duty for video calls {user.on_duty && !connected && <Badge tone="warn">Connecting</Badge>}</button>
    </div>);
}
