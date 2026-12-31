import { Ambulance, ArrowRight, PhoneCall, ShieldCheck, Stethoscope, Video } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CallScreen from '../components/calls/CallScreen';
import { PlaceSearch, type Picked } from '../components/forms/PlacePicker';
import { Badge, Button, Card, Field, Input, Loading, Notice, Page, Select, Textarea, useFeedback } from '../components/ui';
import { api } from '../lib/api';
import { CALL_REASONS, openCamera, ring, useCall, type Call, type SavedCall } from '../lib/calls';
import { clock } from '../lib/format';
import { locate, useAction, useApi, useEvent, useStored } from '../lib/hooks';
import { isStaff } from '../lib/navigation';
import { useSession } from '../lib/session';

const stop = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

export default function Doctor() {
  const { user } = useSession();
  const [saved, setSaved] = useStored<SavedCall | null>('doctor-call', null);
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const helper = isStaff(user);
  const facing = helper ? 'environment' as const : 'user' as const; // a volunteer shows the patient
  return (
    <Page title="Video call with a doctor" lead={helper ? 'Go to the person, start the call and show the medical team what you see.' : 'Show the medical team what is wrong. Whoever is free first picks up.'}>
      {saved ? <Live key={saved.reference} saved={saved} camera={camera} facing={facing} setCamera={setCamera} clear={() => { stop(camera); setCamera(null); setSaved(null); }} />
        : <Start helper={helper} facing={facing} onStart={(call, stream) => { setCamera(stream); setSaved(call); }} />}
    </Page>);
}

function Start({ helper, facing, onStart }: { helper: boolean; facing: 'user' | 'environment'; onStart: (call: SavedCall, camera: MediaStream) => void }) {
  const { user } = useSession();
  const { demo } = useEvent();
  const [params] = useSearchParams();
  const at = params.get('at')?.split(',').map(Number);
  const [place, setPlace] = useState<Picked | null>(at?.length === 2 && at.every(Number.isFinite) ? { name: params.get('place') || 'Chosen place', at: [at[0], at[1]] } : null);
  const team = useApi<{ on_duty: number; free: number }>('/calls/duty', 8000);
  const { busy, error, run } = useAction();
  const nobody = team.data?.on_duty === 0;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(async () => {
      const stream = await openCamera(facing);
      try {
        // The place helps an ambulance, but the call must not wait long for it.
        const found = place ?? await Promise.race([
          locate().then((p): Picked => ({ name: 'Position from the phone', at: [p.lat, p.lon] })).catch(() => null),
          new Promise<null>((resolve) => { window.setTimeout(() => resolve(null), 4000); })]);
        onStart(await api<SavedCall>('/calls', { json: {
          reason: form.get('reason'), phone: form.get('phone'), name: form.get('name') || null, details: form.get('details') || null,
          place: found?.name ?? null, lat: found?.at[0] ?? null, lon: found?.at[1] ?? null } }), stream);
      } catch (problem) { stop(stream); throw problem; }
    });
  };
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
      <Card title="Start the call" icon={Video} aside={team.data && (nobody ? <Badge tone="danger">Nobody on duty</Badge> : <Badge tone={team.data.free ? 'good' : 'warn'}>{team.data.free ? `${team.data.free} free now` : 'Everyone is in a call'}</Badge>)}>
        <form className="space-y-4" onSubmit={submit}>
          <Field label="What is wrong?"><Select name="reason" options={CALL_REASONS} /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Phone number" hint="If the video stops, the doctor calls this number."><Input name="phone" type="tel" required minLength={5} maxLength={25} pattern="[0-9+\(\)\-\s]+" defaultValue={user?.phone ?? ''} /></Field>
            <Field label={helper ? 'Name of the patient (optional)' : 'Your name (optional)'}><Input name="name" maxLength={120} defaultValue={helper ? '' : user?.name} /></Field></div>
          <Field label="What happened? (optional)"><Textarea name="details" rows={2} maxLength={300} defaultValue={params.get('details') ?? ''} /></Field>
          <PlaceSearch label="Where are you? (optional)" value={place} onChange={setPlace} />
          {error && <Notice kind="error">{error}</Notice>}
          {nobody && <Notice kind="warning">No one from the medical team can pick up right now. Call <a className="font-semibold underline" href="tel:108">108</a>, or <Link className="font-semibold underline" to="/sos">send an SOS request</Link>.</Notice>}
          <Button type="submit" variant="danger" size="lg" className="w-full" busy={busy} disabled={nobody || !team.data}><Video size={19} aria-hidden /> Call the medical team</Button>
          <p className="text-xs text-muted">Your browser asks for the camera, the microphone and your position.{demo && ' This is a demonstration: nobody real may answer.'}</p>
        </form></Card>
      <div className="space-y-6">
        <a href="tel:108" className="flex items-center gap-4 rounded-2xl bg-danger p-5 text-white dark:text-[#2a0507]"><PhoneCall size={26} aria-hidden /><span><b className="block font-display text-2xl leading-tight">In danger, call 108 first</b><span className="text-sm">A video call does not replace an ambulance.</span></span></a>
        <Card title="What happens" icon={Stethoscope}><ol className="space-y-3 text-sm">{[
          'Everyone from the medical team who is on duty hears the call.', 'The first to pick up sees and hears you. You see and hear them.',
          'They can ask for an ambulance during the call, and you follow it on the SOS page.', 'Their written advice stays here after the call.'].map((text, i) => (
          <li key={text} className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">{i + 1}</span>{text}</li>))}</ol></Card>
        <Card title="Private" icon={ShieldCheck}><p className="text-sm text-muted">Picture and sound are encrypted between the two devices. Trinetra never records them. Your answers on this page and the advice are kept for 30 days.</p></Card>
      </div>
    </div>);
}

function Live({ saved, camera, facing, setCamera, clear }: {
  saved: SavedCall; camera: MediaStream | null; facing: 'user' | 'environment'; setCamera: (stream: MediaStream) => void; clear: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const headers: Record<string, string> = saved.token ? { 'X-Call-Token': saved.token } : {};
  const first = useApi<Call>(`/calls/${saved.reference}`, 0, headers);
  const running = first.data?.status === 'ringing' || first.data?.status === 'active';
  const { call: latest, team, remote, connected, together, line, over, replaceVideo } = useCall(saved, 'caller', camera, running && (camera !== null || problem !== null));
  const call = latest ?? first.data;
  const { confirm } = useFeedback();
  useEffect(() => { // after a reload the camera has to be opened again
    if (!running || camera || problem) return;
    let gone = false;
    openCamera(facing).then((stream) => { if (gone) stop(stream); else setCamera(stream); }, (reason: Error) => { if (!gone) setProblem(reason.message); });
    return () => { gone = true; };
  }, [running, camera, problem, facing, setCamera]);
  useEffect(() => { if (over) stop(camera); }, [over, camera]);
  useEffect(() => () => stop(camera), [camera]);
  const ringing = running && call?.status === 'ringing';
  useEffect(() => (ringing ? ring('waiting') : undefined), [ringing]);

  if (first.error || line === 'refused') return <Card title="This call is not available"><p className="mb-4 text-sm text-muted">{first.error ?? 'It may have been deleted.'}</p><Button onClick={clear}>New call</Button></Card>;
  if (!call) return <Card><Loading /></Card>;
  if (over || !running) return <After call={call} saved={saved} headers={headers} clear={clear} />;
  if (line === 'elsewhere') return <Notice>This call is open in another window. Use that one, or close it and reload this page.</Notice>;
  const end = async () => {
    if (call.status === 'ringing' || await confirm({ title: 'End the call?', text: 'The doctor can no longer see you.', action: 'Hang up', danger: true }))
      await api(`/calls/${saved.reference}/end`, { method: 'POST', headers }).catch(() => {});
  };
  const note = call.status === 'ringing' ? (team && team.free === 0 ? 'Everyone is in a call. Please wait, or call 108.' : `Ringing the medical team${team ? `, ${team.free} free` : ''}`)
    : line !== 'open' ? 'Connection lost, trying again' : together ? 'Connecting the picture' : `${call.doctor} is joining`;
  const news = call.advice || call.sos_reference || problem;
  return (
    <CallScreen title={call.doctor ?? 'Medical team'} note={note} local={camera} remote={remote} connected={connected} answeredAt={call.answered_at} facing={facing}
      onEnd={() => void end()} onNewCamera={(stream) => { void replaceVideo(stream.getVideoTracks()[0]); setCamera(stream); }}
      panel={news ? <div className="space-y-3">
        {problem && <Notice kind="warning">{problem}</Notice>}
        {call.sos_reference && <Notice kind="success">An ambulance was requested for you: <b>{call.sos_reference}</b>.</Notice>}
        {call.advice && <div><h2 className="text-lg">Advice from <span className="notranslate">{call.doctor}</span></h2><p className="notranslate whitespace-pre-line">{call.advice}</p></div>}</div> : undefined} />);
}

function After({ call, saved, headers, clear }: { call: Call; saved: SavedCall; headers: Record<string, string>; clear: () => void }) {
  const { busy, error, run } = useAction();
  const [, setSos] = useStored<SavedCall | null>('sos', null);
  const { user } = useSession();
  const [sos, setReference] = useState(call.sos_reference);
  const track = (reference: string) => { if (saved.token && !user) setSos({ reference, token: saved.token }); };
  const send = () => void run(async () => {
    const at = call.lat === null ? await locate() : null;
    const { reference } = await api<{ reference: string }>(`/calls/${call.reference}/sos`, { json: at ? { lat: at.lat, lon: at.lon } : {}, headers });
    setReference(reference);
  });
  const talked = call.answered_at && call.ended_at ? (new Date(call.ended_at).getTime() - new Date(call.answered_at).getTime()) / 1000 : null;
  const missed = call.status === 'missed';
  return (
    <Card title={missed ? 'Nobody could pick up' : talked !== null ? 'The call is over' : 'You hung up'} icon={Video} className="max-w-2xl" aside={call.reference}>
      <div className="space-y-4">
        {missed && <Notice kind="warning">The medical team sees your missed call and number. If it is urgent, do not wait: call <a className="font-semibold underline" href="tel:108">108</a>.</Notice>}
        {talked !== null && <p>You spoke with <b className="notranslate">{call.doctor}</b> for {clock(talked)}.</p>}
        {call.advice && <div className="rounded-xl bg-brand-soft p-4"><h2 className="mb-1 text-lg text-brand">Advice</h2><p className="notranslate whitespace-pre-line">{call.advice}</p></div>}
        {sos ? <Button asChild><Link to={user ? `/sos?ref=${sos}` : '/sos'} onClick={() => track(sos)}><Ambulance size={18} aria-hidden /> Follow the ambulance <ArrowRight size={16} aria-hidden /></Link></Button>
          : missed && <Button variant="danger" busy={busy} onClick={send}><Ambulance size={18} aria-hidden /> Ask for an ambulance instead</Button>}
        {error && <Notice kind="error">{error}</Notice>}
        <div><Button variant="secondary" onClick={clear}>{missed ? 'Call again' : 'New call'}</Button></div>
      </div>
    </Card>);
}
