import { Copy, KeyRound, MoreHorizontal, Power, ShieldCheck, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Avatar, Badge, Button, Card, Dialog, Empty, Field, Input, Loading, Menu, MenuItem, Notice, Page, Select, Table, useFeedback } from '../../components/ui';
import { api, type Permission, type Role } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import { ROLE_NAMES, ROLE_TEXT } from '../../lib/labels';
import { useSession } from '../../lib/session';

interface Person { id: number; name: string; email: string; phone: string | null; role: Role; is_active: number; must_change_password: number; last_login_at: string | null }
const ROLES = Object.entries(ROLE_NAMES) as [Role, string][];
const PERMISSION_TEXT: Record<Permission, string> = {
  'cases.view': 'See lost and found reports', 'cases.review': 'Decide on matches, see contacts', 'footage.use': 'Cameras and footage',
  'alerts.view': 'See alerts', 'alerts.manage': 'Handle alerts', 'zones.manage': 'Edit zones', 'sos.view': 'See SOS requests',
  'sos.manage': 'Answer SOS, send ambulances', 'camps.manage': 'Manage medical camps', 'calls.answer': 'Answer emergency video calls', 'incidents.work': 'Take and solve problems',
  'incidents.manage': 'Check and assign problems', 'announcements.manage': 'Publish announcements', 'overview.view': 'See event figures',
  'exports.create': 'Export figures', 'users.manage': 'Manage accounts', 'audit.view': 'Read the activity log', 'system.view': 'See system status',
};

export default function People() {
  const { user } = useSession();
  const [role, setRole] = useState('');
  const [text, setText] = useState('');
  const { data, error, reload } = useApi<Person[]>(`/admin/users?q=${encodeURIComponent(text)}${role && `&role=${role}`}`);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [secret, setSecret] = useState<{ name: string; email: string; temporary_password: string } | null>(null);
  const action = useAction();
  const { confirm, toast } = useFeedback();
  const reset = async (person: Person) => {
    if (!await confirm({ title: `Reset the password of ${person.name}?`, text: 'They are signed out everywhere and get a temporary password.', action: 'Reset password' })) return;
    await action.run(async () => { setSecret(await api(`/admin/users/${person.id}/password`, { method: 'POST' })); reload(); });
  };
  const flip = async (person: Person) => {
    const off = Boolean(person.is_active);
    if (off && !await confirm({ title: `Turn off the account of ${person.name}?`, text: 'They are signed out at once and cannot sign in. Their records stay.', action: 'Turn off', danger: true })) return;
    await action.run(async () => { await api(`/admin/users/${person.id}`, { method: 'PATCH', json: { is_active: !off } }); toast(off ? 'Account turned off' : 'Account turned on'); reload(); });
  };
  return (
    <Page title="People and roles" lead="Create staff accounts and decide what each person can do." actions={<Button onClick={() => setAdding(true)}><UserPlus size={17} aria-hidden /> Add a person</Button>}>
      {action.error && <Notice kind="error" className="mb-4">{action.error}</Notice>}
      <Card>
        <div className="mb-4 flex flex-wrap gap-3"><Input type="search" className="max-w-xs" aria-label="Search people" placeholder="Name or email" value={text} onChange={(e) => setText(e.target.value)} />
          <Select className="w-auto" aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} options={[['', 'Every role'], ...ROLES]} /></div>
        {error ? <Notice kind="error">{error}</Notice> : !data ? <Loading /> : data.length === 0 ? <Empty>Nobody matches.</Empty> : (
          <Table head={['Person', 'Role', 'Status', 'Last sign-in', '']}>{data.map((person) => (
            <tr key={person.id}>
              <td><span className="notranslate flex items-center gap-3"><Avatar name={person.name} className="max-sm:hidden" /><span><b className="font-semibold">{person.name}</b><span className="block text-muted">{person.email}</span></span></span></td>
              <td><Badge tone={person.role === 'pilgrim' ? 'neutral' : 'brand'}>{ROLE_NAMES[person.role]}</Badge></td>
              <td>{!person.is_active ? <Badge tone="danger">Off</Badge> : person.must_change_password ? <Badge tone="warn">Temporary password</Badge> : <Badge tone="good">Active</Badge>}</td>
              <td className="whitespace-nowrap text-muted">{timeAgo(person.last_login_at)}</td>
              <td className="text-right">{person.id === user?.id ? <span className="text-muted">You</span> : (
                <Menu trigger={<Button variant="ghost" size="icon" aria-label={`Change ${person.name}`} disabled={action.busy}><MoreHorizontal size={18} /></Button>}>
                  <MenuItem onSelect={() => setEditing(person)}><ShieldCheck size={16} aria-hidden /> Change role</MenuItem>
                  <MenuItem onSelect={() => void reset(person)}><KeyRound size={16} aria-hidden /> Reset password</MenuItem>
                  <MenuItem onSelect={() => void flip(person)}><Power size={16} aria-hidden /> {person.is_active ? 'Turn off' : 'Turn on'}</MenuItem>
                </Menu>)}</td>
            </tr>))}</Table>)}
      </Card>
      <RoleTable />
      <AddPerson open={adding} onClose={() => setAdding(false)} onCreated={(created) => { setAdding(false); setSecret(created); reload(); }} />
      {editing && <ChangeRole person={editing} onClose={(changed) => { setEditing(null); if (changed) { toast('Role changed'); reload(); } }} />}
      <Dialog open={secret !== null} onOpenChange={() => setSecret(null)} title="Temporary password" description="Shown only once. Give it to the person yourself, for example by phone. They choose their own at the first sign-in.">
        <p className="notranslate text-sm">{secret?.name}, {secret?.email}</p>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-sunken p-3"><code className="notranslate flex-1 text-lg font-semibold break-all">{secret?.temporary_password}</code>
          <Button variant="secondary" size="sm" onClick={() => void navigator.clipboard?.writeText(secret!.temporary_password).then(() => toast('Copied'))}><Copy size={15} aria-hidden /> Copy</Button></div>
      </Dialog>
    </Page>);
}

function RoleChoice({ value, onChange }: { value: Role; onChange: (role: Role) => void }) {
  return (
    <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">Role</legend>{ROLES.map(([role, name]) => (
      <label key={role} className={`flex cursor-pointer gap-3 rounded-xl border p-3 text-sm ${value === role ? 'border-brand bg-brand-soft' : 'border-line'}`}>
        <input type="radio" name="role" className="mt-0.5 accent-brand" checked={value === role} onChange={() => onChange(role)} /><span><b className="font-semibold">{name}</b><span className="block text-muted">{ROLE_TEXT[role]}</span></span></label>))}</fieldset>);
}

function AddPerson({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (created: Person & { temporary_password: string }) => void }) {
  const [role, setRole] = useState<Role>('volunteer');
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void run(async () => onCreated(await api('/admin/users', { json: { name: form.get('name'), email: form.get('email'), phone: form.get('phone') || null, role } })));
  };
  return (
    <Dialog open={open} onOpenChange={onClose} title="Add a person" wide><form className="space-y-4" onSubmit={submit}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label="Name"><Input name="name" required maxLength={120} /></Field><Field label="Phone (optional)"><Input name="phone" type="tel" maxLength={25} pattern="[0-9+\(\)\-\s]+" /></Field></div>
      <Field label="Email" hint="Used to sign in. No email is sent."><Input name="email" type="email" required maxLength={200} /></Field>
      <RoleChoice value={role} onChange={setRole} />
      {error && <Notice kind="error">{error}</Notice>}<Button type="submit" busy={busy}>Create account</Button></form></Dialog>);
}

function ChangeRole({ person, onClose }: { person: Person; onClose: (changed: boolean) => void }) {
  const [role, setRole] = useState(person.role);
  const { busy, error, run } = useAction();
  return (
    <Dialog open onOpenChange={() => onClose(false)} title={`Role of ${person.name}`} description="The change applies at once. They have to sign in again." wide>
      <div className="space-y-4"><RoleChoice value={role} onChange={setRole} />{error && <Notice kind="error">{error}</Notice>}
        <Button busy={busy} disabled={role === person.role} onClick={() => void run(async () => { await api(`/admin/users/${person.id}`, { method: 'PATCH', json: { role } }); onClose(true); })}>Change role</Button></div></Dialog>);
}

function RoleTable() {
  const { data } = useApi<{ permissions: Permission[]; roles: Record<Role, Permission[]> }>('/admin/roles');
  if (!data) return null;
  return (
    <Card title="What each role can do" className="mt-6">
      <Table head={['', ...ROLES.map(([, name]) => name)]}>{data.permissions.map((permission) => (
        <tr key={permission}><th className="font-normal">{PERMISSION_TEXT[permission]}</th>{ROLES.map(([role]) => <td key={role}>{data.roles[role].includes(permission) ? <Badge tone="good">Yes</Badge> : <span className="text-muted">No</span>}</td>)}</tr>))}</Table>
      <p className="mt-3 text-xs text-muted">Everyone, signed in or not, can report a missing or found person, send an SOS, report a problem and use the map. The server checks these rules on every request.</p>
    </Card>);
}
