import { FileSearch, HeartHandshake, KeyRound, ShieldCheck, Siren, TriangleAlert, UserRound, Video } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CaseStatusDialog } from '../components/CaseStatus';
import { IncidentStatusDialog } from '../components/IncidentStatus';
import { Badge, Button, Card, Dialog, Empty, Field, Input, Loading, Notice, Page, Tabs, Textarea, useFeedback } from '../components/ui';
import { api, type MySpace, type User } from '../lib/api';
import { CALL_STATUS, reasonName } from '../lib/calls';
import { timeAgo } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { CASE_STATUS, incidentName, INCIDENT_STATUS, ROLE_NAMES, ROLE_TEXT, SOS_STATUS, sosName } from '../lib/labels';
import { useSession } from '../lib/session';

type Tab = 'overview' | 'profile' | 'security';

export default function Account() {
  const [params, setParams] = useSearchParams();
  const { user } = useSession();
  if (!user) return null;
  const tab = (user.must_change_password ? 'security' : params.get('tab') ?? 'overview') as Tab;
  return (
    <Page title="My space" lead={<><span className="notranslate">{user.name}</span> · {ROLE_NAMES[user.role]}</>}>
      {user.must_change_password && <Notice kind="warning" className="mb-6">You signed in with a temporary password. Choose your own to continue.</Notice>}
      <Tabs value={tab} onChange={(next) => setParams(next === 'overview' ? {} : { tab: next })} tabs={[['overview', 'Overview'], ['profile', 'Profile'], ['security', 'Security']]}>
        {tab === 'overview' ? <Overview /> : tab === 'profile' ? <Profile user={user} /> : <Security user={user} />}
      </Tabs>
    </Page>);
}

function Overview() {
  const { data, error, reload } = useApi<MySpace>('/me', 20_000);
  const [person, setPerson] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!data) return error ? <Notice kind="error">{error}</Notice> : <Loading />;
  const row = 'flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left text-sm hover:bg-sunken';
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card title="People I reported" icon={FileSearch} aside={<Link className="link" to="/lost-found">New report</Link>}>
        {data.cases.length === 0 ? <Empty>Reports of missing or found people appear here.</Empty>
          : <ul className="divide-y divide-line">{data.cases.map((c) => <li key={c.reference}><button type="button" className={row} onClick={() => setPerson(c.reference)}>
              <span className="min-w-0 flex-1"><b className="notranslate font-semibold">{c.name ?? 'Name unknown'}</b><span className="block text-muted">{c.kind === 'missing' ? 'Missing' : 'Found'} · {c.reference} · {timeAgo(c.created_at)}</span></span>
              {c.confirmed > 0 && c.status === 'open' ? <Badge tone="good">Match confirmed</Badge> : c.being_reviewed > 0 ? <Badge tone="warn">Match being checked</Badge> : <Badge tone={CASE_STATUS[c.status][1]}>{CASE_STATUS[c.status][0]}</Badge>}</button></li>)}</ul>}
      </Card>
      <Card title="My SOS requests" icon={Siren} aside={<Link className="link" to="/sos">Open SOS</Link>}>
        {data.sos.length === 0 ? <Empty>Requests to the medical team appear here.</Empty>
          : <ul className="divide-y divide-line">{data.sos.map((s) => <li key={s.reference}><Link to={`/sos?ref=${s.reference}`} className={row}>
              <span className="flex-1"><b className="font-semibold">{sosName(s.need)}</b><span className="block text-muted">{s.reference} · {timeAgo(s.created_at)}{s.ambulance && ` · ${s.ambulance}`}</span></span>
              <Badge tone={SOS_STATUS[s.status][1]}>{SOS_STATUS[s.status][0]}</Badge></Link></li>)}</ul>}
      </Card>
      {data.calls.length > 0 && <Card title="My video calls" icon={Video} aside={<Link className="link" to="/doctor">Call a doctor</Link>}>
        <ul className="divide-y divide-line text-sm">{data.calls.map((c) => <li key={c.reference} className="px-2 py-3"><div className="flex items-center gap-3"><span className="flex-1"><b className="font-semibold">{reasonName(c.reason)}</b><span className="block text-muted">{c.reference} · {timeAgo(c.created_at)}{c.doctor && <> · <span className="notranslate">{c.doctor}</span></>}</span></span><Badge tone={CALL_STATUS[c.status][1]}>{CALL_STATUS[c.status][0]}</Badge></div>
          {c.advice && <p className="notranslate mt-2 rounded-lg bg-brand-soft p-3 whitespace-pre-line text-brand">{c.advice}</p>}</li>)}</ul></Card>}
      <Card title="Problems I reported" icon={TriangleAlert} aside={<Link className="link" to="/report">Report a problem</Link>}>
        {data.incidents.length === 0 ? <Empty>Broken taps, blocked paths and other problems you report appear here.</Empty>
          : <ul className="divide-y divide-line">{data.incidents.map((i) => <li key={i.reference}><button type="button" className={row} onClick={() => setProblem(i.reference)}>
              <span className="min-w-0 flex-1"><b className="font-semibold">{incidentName(i.kind)}</b><span className="notranslate block truncate text-muted">{i.place ?? i.reference} · {timeAgo(i.created_at)}</span></span>
              <Badge tone={INCIDENT_STATUS[i.status][1]}>{INCIDENT_STATUS[i.status][0]}</Badge></button></li>)}</ul>}
      </Card>
      <Card title="My family" icon={HeartHandshake}>
        {data.family ? <div className="flex flex-wrap items-center gap-3 text-sm"><p className="mr-auto"><b className="notranslate text-base">{data.family.name}</b><span className="block text-muted">{data.family.members} {data.family.members === 1 ? 'member' : 'members'} · code <span className="notranslate font-mono">{data.family.code}</span></span></p><Button asChild variant="soft"><Link to="/family">Open the map</Link></Button></div>
          : <Empty action={<Button asChild variant="soft"><Link to="/family">Start or join a group</Link></Button>}>See your family on one private map and get a notice when someone is too far away.</Empty>}
      </Card>
      {person && <CaseStatusDialog reference={person} onClose={() => { setPerson(null); reload(); }} />}
      {problem && <IncidentStatusDialog reference={problem} onClose={() => setProblem(null)} />}
    </div>);
}

function Profile({ user }: { user: User }) {
  const { setUser } = useSession();
  const { toast } = useFeedback();
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const json = Object.fromEntries([...new FormData(e.currentTarget)].map(([key, value]) => [key, value || null]));
    void run(async () => { setUser((await api<{ user: User }>('/account', { method: 'PUT', json })).user); toast('Profile saved'); });
  };
  const phone = { type: 'tel', maxLength: 25, pattern: '[0-9+\\(\\)\\-\\s]+' };
  return (
    <form onSubmit={submit} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card title="About you" icon={UserRound}><div className="space-y-4">
        <Field label="Name"><Input name="name" defaultValue={user.name} required maxLength={120} /></Field>
        <Field label="Phone" hint="Filled in for you when you report or ask for help."><Input name="phone" defaultValue={user.phone ?? ''} {...phone} /></Field>
        <Field label="Email" hint="An administrator can change this."><Input value={user.email} disabled readOnly /></Field></div></Card>
      <Card title="In an emergency" icon={Siren}><div className="space-y-4">
        <Field label="Person to call"><Input name="emergency_name" defaultValue={user.emergency_name ?? ''} maxLength={120} /></Field>
        <Field label="Their phone"><Input name="emergency_phone" defaultValue={user.emergency_phone ?? ''} {...phone} /></Field>
        <Field label="Medical notes" hint="Allergies, conditions, medicines. You choose on each SOS whether to send these."><Textarea name="medical_notes" defaultValue={user.medical_notes ?? ''} rows={3} maxLength={500} /></Field></div></Card>
      <div className="lg:col-span-2">{error && <Notice kind="error" className="mb-3">{error}</Notice>}<Button type="submit" busy={busy}>Save profile</Button></div>
    </form>);
}

function Security({ user }: { user: User }) {
  const { setUser } = useSession();
  const { toast } = useFeedback();
  const { busy, error, run } = useAction();
  const removal = useAction();
  const [leaving, setLeaving] = useState(false);
  const change = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const target = e.currentTarget, form = new FormData(target);
    void run(async () => {
      if (form.get('new') !== form.get('again')) throw new Error('The two new passwords are not the same.');
      setUser((await api<{ user: User }>('/account/password', { method: 'PUT', json: { current: form.get('current'), new: form.get('new') } })).user);
      target.reset();
      toast('Password changed. Other devices were signed out.');
    });
  };
  const remove = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get('password');
    void removal.run(async () => { await api('/account/delete', { json: { password } }); window.location.assign('/'); });
  };
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <Card title="Password" icon={KeyRound}><form className="space-y-4" onSubmit={change}>
        <Field label="Current password"><Input name="current" type="password" required autoComplete="current-password" /></Field>
        <Field label="New password" hint="At least 8 characters."><Input name="new" type="password" required minLength={8} maxLength={200} autoComplete="new-password" /></Field>
        <Field label="New password again"><Input name="again" type="password" required minLength={8} maxLength={200} autoComplete="new-password" /></Field>
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" busy={busy}>Change password</Button></form></Card>
      <div className="space-y-6">
        <Card title="Your role" icon={ShieldCheck}><Badge tone="brand">{ROLE_NAMES[user.role]}</Badge><p className="mt-2 text-sm text-muted">{ROLE_TEXT[user.role]}</p></Card>
        {!user.must_change_password && <Card title="Delete the account">
          <p className="mb-4 text-sm text-muted">Deletes your profile, your reports with their photos, and your place in the family group. SOS and problem records stay without your account.</p>
          <Button variant="secondary" onClick={() => setLeaving(true)}>Delete my account</Button></Card>}
      </div>
      <Dialog open={leaving} onOpenChange={setLeaving} title="Delete your account?" description="This cannot be undone.">
        <form className="space-y-4" onSubmit={remove}><Field label="Your password"><Input name="password" type="password" required autoComplete="current-password" /></Field>
          {removal.error && <Notice kind="error">{removal.error}</Notice>}<Button type="submit" variant="danger" busy={removal.busy}>Delete everything</Button></form>
      </Dialog>
    </div>);
}
