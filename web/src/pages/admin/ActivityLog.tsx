import { Activity } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, Empty, Input, Loading, Notice, Page, Table } from '../../components/ui';
import { api, type Role } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { useAction, useApi } from '../../lib/hooks';
import { ROLE_NAMES } from '../../lib/labels';

interface Entry { id: number; person: string; role: Role; action: string; target: string | null; created_at: string }

export default function ActivityLog() {
  const [text, setText] = useState('');
  return (
    <Page title="Activity log" lead="Who changed what. Entries are kept for 90 days and cannot be edited here.">
      <Card><Input type="search" className="mb-4 max-w-sm" aria-label="Search the log" placeholder="Person, action or reference" value={text} onChange={(e) => setText(e.target.value)} />
        <Entries key={text} text={text} /></Card>
    </Page>);
}

function Entries({ text }: { text: string }) {
  const path = `/admin/audit?q=${encodeURIComponent(text)}`;
  const { data, error } = useApi<Entry[]>(path, 30_000);
  const [older, setOlder] = useState<Entry[]>([]);
  const [end, setEnd] = useState(false);
  const more = useAction();
  if (!data) return error ? <Notice kind="error">{error}</Notice> : <Loading />;
  const seen = new Set(data.map((e) => e.id));
  const all = [...data, ...older.filter((e) => !seen.has(e.id))];
  if (!all.length) return <Empty icon={Activity}>Nothing matches.</Empty>;
  const load = () => void more.run(async () => {
    const next = await api<Entry[]>(`${path}&before=${all.at(-1)!.id}`);
    setOlder([...older, ...next]);
    setEnd(next.length < 100);
  });
  return (
    <>
      <Table head={['When', 'Person', 'What', 'On']}>{all.map((e) => (
        <tr key={e.id}><td className="whitespace-nowrap text-muted">{dateTime(e.created_at)}</td>
          <td><span className="notranslate font-semibold">{e.person}</span> <Badge>{ROLE_NAMES[e.role]}</Badge></td><td>{e.action}</td><td className="notranslate text-muted">{e.target}</td></tr>))}</Table>
      {more.error && <Notice kind="error">{more.error}</Notice>}
      {all.length >= 100 && !end && <Button variant="secondary" className="mt-4" busy={more.busy} onClick={load}>Show older entries</Button>}
    </>);
}
