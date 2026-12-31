import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { dateTime } from '../lib/format';
import { useAction, useApi } from '../lib/hooks';
import { CASE_STATUS } from '../lib/labels';
import { Badge, Button, Dialog, Loading, Notice, useFeedback } from './ui';

export interface CaseProgress {
  reference: string; kind: 'missing' | 'found'; status: string; name: string | null; created_at: string; being_reviewed: number;
  confirmed_sightings: { source: string; seen_at: string | null; reviewed_at: string; place: string | null; lat: number | null; lon: number | null }[];
}

/** What a reporter may know: confirmed matches, and how many are still being checked. */
export function CaseStatus({ status, token, onWithdrawn }: { status: CaseProgress; token?: string; onWithdrawn: () => void }) {
  const { confirm, toast } = useFeedback();
  const { busy, error, run } = useAction();
  const withdraw = async () => {
    if (!await confirm({ title: 'Withdraw this report?', text: 'The search stops and the photos are deleted. This cannot be undone.', action: 'Withdraw report', danger: true })) return;
    await run(async () => {
      await api(`/lost-found/track/${encodeURIComponent(status.reference)}`, { method: 'DELETE', headers: token ? { 'X-Case-Token': token } : {} });
      toast('Report withdrawn and photos deleted');
      onWithdrawn();
    });
  };
  const open = status.status === 'open';
  return (
    <div className="space-y-3 text-sm">
      <p className="flex flex-wrap items-center gap-2"><Badge tone={CASE_STATUS[status.status]?.[1]}>{CASE_STATUS[status.status]?.[0] ?? status.status}</Badge> <span className="text-muted">{status.reference} · reported {dateTime(status.created_at)}</span></p>
      {status.being_reviewed > 0 && open && <Notice>The team is checking {status.being_reviewed} possible {status.being_reviewed === 1 ? 'match' : 'matches'}.</Notice>}
      {status.confirmed_sightings.map((s, i) => (
        <Notice key={i} kind="success"><b>Confirmed {s.source === 'report' ? 'by a report' : 'on camera'}</b><br />{s.place ?? 'Place not recorded'} · {dateTime(s.seen_at ?? s.reviewed_at)}
          {s.lat !== null && <><br /><Link className="underline" to={`/map?to=${s.lat},${s.lon}&name=${encodeURIComponent(s.place ?? 'Sighting')}`}>Show on the map</Link></>}</Notice>))}
      {status.confirmed_sightings.length === 0 && status.being_reviewed === 0 && open && <p>No match yet. New reports and footage are checked as they arrive.</p>}
      {error && <Notice kind="error">{error}</Notice>}
      {open && <Button variant="secondary" busy={busy} onClick={() => void withdraw()}>Withdraw report</Button>}
    </div>);
}

export function CaseStatusDialog({ reference, onClose }: { reference: string; onClose: () => void }) {
  const { data, error } = useApi<CaseProgress>(`/lost-found/track/${reference}`);
  return (
    <Dialog open onOpenChange={onClose} title={data?.name ?? 'Report'}>
      {data ? <CaseStatus status={data} onWithdrawn={onClose} /> : error ? <Notice kind="error">{error}</Notice> : <Loading rows={2} />}
    </Dialog>);
}
