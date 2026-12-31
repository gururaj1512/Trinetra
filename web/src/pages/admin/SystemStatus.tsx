import { Boxes, Database, HardDrive, Image, KeyRound, MemoryStick, Radio, Settings } from 'lucide-react';
import { Badge, Card, Empty, Facts, Loading, Notice, Page, Stat } from '../../components/ui';
import { timeAgo } from '../../lib/format';
import { useApi } from '../../lib/hooks';

interface Status {
  memory_mb: number; database_mb: number; pictures_mb: number; free_disk_gb: number;
  models: { loaded: string[]; missing: string[] };
  sources: { name: string; ok: boolean; last_answer: string | null; last_failure: string | null }[];
  keys: Record<string, boolean>;
  settings: { demo_mode: boolean; registration_open: boolean; https_cookies: boolean; pictures_kept_hours: number; closed_reports_kept_days: number };
}
const KEY_USE: Record<string, string> = { Gemini: 'Assistant answers in 11 languages. Without it, built-in English and Hindi.', TomTom: 'Live traffic colours on the map. Without it, the layer is hidden.' };

export default function SystemStatus() {
  const { data, error } = useApi<Status>('/admin/system', 15_000);
  if (!data) return <Page title="System status">{error ? <Notice kind="error">{error}</Notice> : <Loading rows={4} />}</Page>;
  return (
    <Page title="System status" lead="The one server process, its data and the public services it reads.">
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={MemoryStick} label="Server memory" value={`${data.memory_mb} MB`} note="Without image analysis" /><Stat icon={Database} label="Database" value={`${data.database_mb} MB`} />
        <Stat icon={Image} label="Stored pictures" value={`${data.pictures_mb} MB`} /><Stat icon={HardDrive} tone={data.free_disk_gb < 2 ? 'danger' : 'good'} label="Free disk space" value={`${data.free_disk_gb} GB`} />
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card title="Public services" icon={Radio}>
          {data.sources.length === 0 ? <Empty>No service has been asked since the server started.</Empty>
            : <ul className="divide-y divide-line">{data.sources.map((s) => (
                <li key={s.name} className="flex items-center gap-3 py-2.5 text-sm"><span className="flex-1"><b className="font-semibold capitalize">{s.name}</b><span className="block text-muted">Last answer: {timeAgo(s.last_answer)}</span></span><Badge tone={s.ok ? 'good' : 'warn'}>{s.ok ? 'Working' : 'Not answering'}</Badge></li>))}</ul>}
          <p className="mt-3 text-xs text-muted">When a service does not answer, pages show the last real answer with its age, or say that there is none.</p>
        </Card>
        <div className="space-y-6">
          <Card title="Image analysis" icon={Boxes}>
            {data.models.missing.length > 0 && <Notice kind="warning" className="mb-3">Models not installed: {data.models.missing.join(', ')}. Run: python -m app.vision.models</Notice>}
            <p className="text-sm">{data.models.loaded.length ? <>In memory now: {data.models.loaded.join(', ')}.</> : 'Nothing is loaded. Models load on first use and leave memory after three quiet minutes.'}</p></Card>
          <Card title="Optional keys" icon={KeyRound}><ul className="space-y-3 text-sm">{Object.entries(data.keys).map(([name, set]) => (
            <li key={name} className="flex gap-3"><span className="flex-1"><b className="font-semibold">{name}</b><span className="block text-muted">{KEY_USE[name]}</span></span><Badge tone={set ? 'good' : 'neutral'}>{set ? 'Set' : 'Not set'}</Badge></li>))}</ul>
            <p className="mt-3 text-xs text-muted">Keys live in the .env file on the server. docs/api-keys.md explains how to get them.</p></Card>
          <Card title="Settings" icon={Settings}><Facts items={[['Demonstration mode', data.settings.demo_mode ? 'On' : 'Off'], ['New accounts', data.settings.registration_open ? 'Anyone can register' : 'Only by an administrator'],
            ['Sign-in over HTTPS only', data.settings.https_cookies ? 'Yes' : 'No'], ['Footage pictures kept', `${data.settings.pictures_kept_hours} hours`], ['Photos of closed reports kept', `${data.settings.closed_reports_kept_days} days`]]} /></Card>
        </div>
      </div>
    </Page>);
}
