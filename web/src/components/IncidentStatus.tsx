import type { IncidentStatus as Status } from '../lib/api';
import { dateTime } from '../lib/format';
import { useApi } from '../lib/hooks';
import { INCIDENT_STATUS } from '../lib/labels';
import { Dialog, Loading, Notice } from './ui';

export interface IncidentProgress { reference: string; title: string; description: string; place: string | null; status: Status; history: { status: Status; at: string }[] }
const STEP: Record<Status, string> = {
  new: 'Report received', verified: 'Checked by the control room', in_progress: 'Someone is handling it', resolved: 'Solved', dismissed: 'Closed without action',
};

export function IncidentHistory({ item }: { item: IncidentProgress }) {
  return (
    <div className="text-sm">
      <p className="notranslate">{item.description}</p>
      {item.place && <p className="notranslate text-muted">{item.place}</p>}
      <ol className="mt-4 space-y-3 border-l-2 border-line pl-4">{item.history.map((step, i) => (
        <li key={i} className="relative"><span className={`absolute top-1.5 -left-[21px] size-2 rounded-full ${i === item.history.length - 1 ? 'bg-brand' : 'bg-line-strong'}`} />
          <b className="font-semibold">{STEP[step.status]}</b><span className="block text-muted">{dateTime(step.at)}</span></li>))}</ol>
    </div>);
}

export function IncidentStatusDialog({ reference, token, onClose }: { reference: string; token?: string; onClose: () => void }) {
  const { data, error } = useApi<IncidentProgress>(`/incidents/track/${reference}`, 20_000, token ? { 'X-Incident-Token': token } : undefined);
  return (
    <Dialog open onOpenChange={onClose} title={data?.title ?? 'Problem report'} description={data ? `${data.reference} · ${INCIDENT_STATUS[data.status][0]}` : undefined}>
      {data ? <IncidentHistory item={data} /> : error ? <Notice kind="error">{error}</Notice> : <Loading rows={2} />}
    </Dialog>);
}
