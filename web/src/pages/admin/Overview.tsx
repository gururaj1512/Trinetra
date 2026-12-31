import { Bell, Clock, Download, HeartHandshake, ScanFace, Siren, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import LineChart from '../../components/LineChart';
import { Button, Card, Loading, Menu, MenuItem, Notice, Page, Stat } from '../../components/ui';
import type { Role } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { ROLE_NAMES } from '../../lib/labels';
import { useSession } from '../../lib/session';

interface Figures {
  cases: Record<string, number>; sos: Record<string, number>; incidents: Record<string, number>; to_review: number; open_alerts: number;
  average_hours_to_reunite: number | null; average_minutes_to_dispatch: number | null; people: Partial<Record<Role, number>>;
  days: { date: string; cases: number; sos: number; incidents: number }[];
}
const SERIES = [['cases', 'People reported', 'Lost and found reports per day'], ['sos', 'SOS requests', 'SOS requests per day'], ['incidents', 'Problems reported', 'Problem reports per day']] as const;
const EXPORTS = [['cases', 'Lost and found'], ['sos', 'SOS requests'], ['calls', 'Video calls'], ['incidents', 'Problems']];

export default function Overview() {
  const { can } = useSession();
  const { data, error } = useApi<Figures>('/admin/overview', 30_000);
  if (!data) return <Page title="Overview">{error ? <Notice kind="error">{error}</Notice> : <Loading rows={5} />}</Page>;
  const sum = (table: Record<string, number>, ...names: string[]) => names.reduce((total, name) => total + (table[name] ?? 0), 0);
  const waiting = [
    [data.sos.requested ?? 0, 'SOS requests without an answer', '/medical', Siren],
    [data.to_review, 'possible matches to check', '/lost-found?tab=review', ScanFace],
    [data.incidents.new ?? 0, 'problem reports to check', '/incidents', Wrench],
    [data.open_alerts, 'open alerts', '/monitoring', Bell],
  ] as const;
  return (
    <Page title="Overview" lead="How the whole event is doing, from every part of Trinetra."
      actions={can('exports.create') && (
        <Menu trigger={<Button variant="secondary"><Download size={16} aria-hidden /> Export</Button>}>
          {EXPORTS.map(([id, name]) => <MenuItem key={id} asChild><a href={`/api/admin/export/${id}.csv`} download>{name}, CSV</a></MenuItem>)}
        </Menu>)}>
      <Card title="Waiting for someone" className="mb-6">
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{waiting.map(([count, text, to, Icon]) => (
          <li key={to}><Link to={to} className={`flex items-center gap-3 rounded-xl p-4 ${count ? 'bg-warn-soft text-warn-ink' : 'bg-sunken text-muted'}`}><Icon size={22} aria-hidden /><span><b className="block font-display text-3xl leading-none text-ink">{count}</b><span className="text-sm">{text}</span></span></Link></li>))}</ul>
      </Card>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={ScanFace} label="Searches running" value={sum(data.cases, 'open')} note={`${sum(data.cases, 'open', 'reunited', 'closed', 'withdrawn')} reports in total`} />
        <Stat icon={HeartHandshake} tone="good" label="Reunited" value={sum(data.cases, 'reunited')} note={data.average_hours_to_reunite !== null ? `after ${data.average_hours_to_reunite} hours on average` : 'No missing person yet'} />
        <Stat icon={Clock} label="Average time to dispatch" value={data.average_minutes_to_dispatch !== null ? `${data.average_minutes_to_dispatch} min` : '–'} note={`${sum(data.sos, 'accepted', 'dispatched', 'arrived')} SOS in progress`} />
        <Stat icon={Wrench} label="Problems solved" value={sum(data.incidents, 'resolved')} note={`${sum(data.incidents, 'new', 'verified', 'in_progress')} still open`} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">{SERIES.map(([key, title, label]) => (
        <Card key={key} title={title} aside="Past 14 days">
          <LineChart bars label={label} points={data.days.map((d) => ({ x: new Date(`${d.date}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), y: d[key] }))} />
        </Card>))}</div>
      <Card title="Active accounts" className="mt-6">
        <ul className="flex flex-wrap gap-x-10 gap-y-3">{(Object.keys(ROLE_NAMES) as Role[]).map((role) => <li key={role}><b className="block font-display text-2xl">{data.people[role] ?? 0}</b><span className="text-sm text-muted">{ROLE_NAMES[role]}</span></li>)}</ul>
      </Card>
    </Page>);
}
