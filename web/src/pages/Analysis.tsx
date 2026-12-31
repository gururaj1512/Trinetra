import { AlertTriangle, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import LineChart from '../components/LineChart';
import { Card, Empty, Field, LevelBadge, Loading, Notice, Page, Stat, Tag } from '../components/ui';
import { api, mediaUrl, type Check, type Job, type JobResult, type Zone } from '../lib/api';
import { clock, timeAgo } from '../lib/format';
import { useAction, useApi, useEvent } from '../lib/hooks';

const CHECKS: [Check, string, string][] = [
  ['crowd', 'Crowd size and heatmap', 'Counts people and shows where they gather.'],
  ['weapons', 'Weapons', 'Looks for firearms and knives.'],
  ['scenes', 'Fire and fighting', 'Fire is reliable in daylight colour footage. Fighting is experimental.'],
  ['faces', 'Missing people', 'Compares faces with open missing-person reports.'],
];

export default function Analysis() {
  const [params, setParams] = useSearchParams();
  const id = params.get('job');
  const jobs = useApi<Job[]>('/analysis', 5_000);
  return (
    <Page title="Analyse footage" lead="Upload one video or photo and run every check in a single pass.">
      <div className="grid items-start gap-6 lg:grid-cols-[21rem_1fr]">
        <div className="space-y-6"><UploadForm onStart={(job) => { setParams({ job }); jobs.reload(); }} />
          <Card title="Recent">{jobs.data?.length === 0 && <p className="text-sm text-stone-600">Nothing yet.</p>}
            <ul className="space-y-1">{jobs.data?.map((j) => <li key={j.id}><button type="button" onClick={() => setParams({ job: j.id })}
              className={`flex w-full justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${j.id === id ? 'bg-saffron-100' : 'hover:bg-stone-50'}`}><span className="truncate">{j.filename}</span><span className="shrink-0 text-stone-600">{j.status === 'running' ? `${Math.round(j.progress * 100)}%` : j.status}</span></button></li>)}</ul>
            <p className="mt-3 text-xs text-stone-600">The footage is deleted after analysis. Results are kept for 24 hours.</p></Card></div>
        {id ? <JobView key={id} id={id} /> : <Empty>Upload footage, or choose a recent result.</Empty>}
      </div>
    </Page>);
}

function UploadForm({ onStart }: { onStart: (id: string) => void }) {
  const event = useEvent();
  const zones = useApi<Zone[]>('/zones').data ?? [];
  const [checks, setChecks] = useState<Check[]>(CHECKS.map(([c]) => c));
  const [file, setFile] = useState<File | null>(null);
  const { busy, error, run } = useAction();
  const tooBig = file !== null && file.size > event.max_upload_mb * 1024 * 1024;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const recorded = form.get('recorded_at');
    for (const key of ['zone_id', 'area_m2', 'recorded_at']) if (!form.get(key)) form.delete(key);
    if (recorded) form.set('recorded_at', new Date(String(recorded)).toISOString());
    form.set('checks', checks.join(','));
    void run(async () => onStart((await api<Job>('/analysis', { form })).id));
  };
  return <Card title="New analysis"><form className="space-y-4" onSubmit={submit}>
    <Field label="Video or photo" hint={`MP4, MOV, WebM, AVI, MKV, JPG or PNG, up to ${event.max_upload_mb} MB.`}>
      <input name="file" type="file" required className="field" accept="video/*,image/jpeg,image/png,image/webp,.mkv,.avi" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
    <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">Checks</legend>{CHECKS.map(([check, name, text]) => <label key={check} className="flex gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4" checked={checks.includes(check)} onChange={(e) => setChecks(e.target.checked ? [...checks, check] : checks.filter((c) => c !== check))} /><span><b className="font-medium">{name}</b><span className="block text-xs text-stone-600">{text}</span></span></label>)}</fieldset>
    <Field label="Zone"><select name="zone_id" className="field"><option value="">Not set</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></Field>
    <Field label="Ground area in view, m²" hint="Needed for people per square metre."><input name="area_m2" type="number" min={1} max={1000000} step="any" className="field" /></Field>
    <Field label="Recorded at" hint="Gives sightings a real time."><input name="recorded_at" type="datetime-local" className="field" /></Field>
    {tooBig && <Notice kind="error">This file is larger than {event.max_upload_mb} MB.</Notice>}{error && <Notice kind="error">{error}</Notice>}
    <button className="btn btn-primary w-full" disabled={busy || !checks.length || tooBig}><Upload size={16} aria-hidden /> {busy ? 'Uploading…' : 'Analyse'}</button></form></Card>;
}

function JobView({ id }: { id: string }) {
  const [finished, setFinished] = useState(false);
  const { data: job, error } = useApi<Job>(`/analysis/${id}`, finished ? 0 : 1500);
  const over = job?.status === 'done' || job?.status === 'failed';
  if (over && !finished) setFinished(true);
  if (!job) return error ? <Notice kind="error">{error}</Notice> : <Loading />;
  if (job.status === 'failed') return <Notice kind="error">{job.error}</Notice>;
  if (!job.result) return <Card title={job.filename}><progress className="h-2 w-full accent-saffron-700" value={job.progress} max={1} aria-label="Progress" />
    <p className="mt-2 text-sm text-stone-600">{job.status === 'queued' ? 'Waiting for the file before it.' : `Analysing, ${Math.round(job.progress * 100)}%. You can leave this page.`}</p></Card>;
  return <Result job={job} result={job.result} />;
}

function Result({ job, result }: { job: Job; result: JobResult }) {
  const { crowd, threats, lost_people: lost } = result;
  const video = result.duration > 0;
  return <div className="min-w-0 space-y-6">
    <div className="flex flex-wrap items-center gap-2"><h2 className="mr-2 text-lg font-semibold">{job.filename}</h2><Tag>Risk: {result.risk}</Tag>{result.place && <Tag>{result.place}</Tag>}
      <span className="text-sm text-stone-600">{video ? `${clock(result.duration)} long, ${result.frames} moments checked` : 'Photo'} · {timeAgo(job.finished_at)}</span></div>
    {(result.checks.includes('weapons') || result.checks.includes('scenes')) && <Card title="Weapons, fire and fighting">
      {threats.length === 0 ? <p className="text-sm">Nothing was detected. Small, hidden or distant objects can be missed.</p> : <>
        <Notice kind="warning">Look at each picture before acting. The detector makes mistakes.</Notice>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">{threats.map((t, i) => <li key={i} className="text-sm"><a href={mediaUrl(t.snapshot)} target="_blank" rel="noreferrer"><img src={mediaUrl(t.snapshot)} alt={`${t.title}, marked frame`} className="aspect-video w-full rounded-lg bg-stone-900 object-contain" /></a>
          <p className="mt-2 flex items-center gap-1.5 font-semibold"><AlertTriangle size={16} aria-hidden /> {t.title} <Tag>{t.confidence}</Tag></p>{video && <p className="text-stone-600">{clock(t.start)}{t.end > t.start && ` to ${clock(t.end)}`}</p>}</li>)}</ul></>}</Card>}
    {lost && <Card title="Missing people">{lost.cases_searched === 0 ? <p className="text-sm">There are no open missing-person reports to search for.</p>
      : lost.sightings.length === 0 ? <p className="text-sm">No match among {lost.cases_searched} open {lost.cases_searched === 1 ? 'report' : 'reports'}. Faces that are small, turned away or covered cannot be compared.</p>
      : <ul className="space-y-3">{lost.sightings.map((s) => <li key={s.id} className="flex items-center gap-4 text-sm">{s.face && <img src={mediaUrl(s.face)} alt="" className="size-16 rounded-lg object-cover" />}
          <span className="flex-1"><b className="notranslate">{s.case_name ?? s.reference}</b><span className="block text-stone-600">{s.strength === 'strong' ? 'Strong' : 'Possible'} match, similarity {Math.round(s.score * 100)}{s.start_seconds !== null && video && ` · at ${clock(s.start_seconds)}`}</span></span>
          <Link className="btn btn-secondary" to={`/lost-found?tab=review&case=${s.case_id}`}>Review</Link></li>)}</ul>}</Card>}
    {crowd && <Card title="Crowd" aside={<LevelBadge level={crowd.level} />}>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Stat label={video ? 'Most people at once' : 'People'} value={crowd.method === 'density' ? `~${crowd.peak.toLocaleString('en-IN')}` : crowd.peak} note={crowd.method === 'density' ? 'Estimate for a dense crowd' : 'Counted one by one'} />
        <Stat label="People per m²" value={crowd.density ?? '–'} note={crowd.density === null ? 'Add the ground area' : undefined} />
        <Stat label="Suggested police" value={crowd.staffing.police} note="1 per 100 people, above 100" /><Stat label="Suggested medics" value={crowd.staffing.medics} note="1 per 500 people, above 100" /></div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2"><figure><img src={mediaUrl(crowd.original)} alt="Busiest frame" className="w-full rounded-lg" /><figcaption className="mt-1 text-xs text-stone-600">Busiest moment</figcaption></figure>
        <figure><img src={mediaUrl(crowd.heatmap)} alt="Crowd heatmap" className="w-full rounded-lg" /><figcaption className="mt-1 text-xs text-stone-600">Heatmap. Warmer colours mean more people.</figcaption></figure></div>
      {crowd.hotspots.length > 0 && <p className="mt-3 text-sm">Most people are in the {crowd.hotspots.map((h) => `${h.area} (${Math.round(h.share * 100)}%)`).join(', ')} of the picture.</p>}
      {video && result.timeline.length > 1 && <div className="mt-5"><h3 className="mb-2 text-sm font-semibold">People over time</h3><LineChart label="People counted over time" points={result.timeline.map((p) => ({ x: clock(p.seconds), y: p.people ?? 0 }))} /></div>}
      {crowd.video && <details className="mt-4 text-sm"><summary className="cursor-pointer font-medium">Heatmap video</summary><video controls muted preload="none" className="mt-2 w-full rounded-lg" src={mediaUrl(crowd.video)} /></details>}</Card>}
  </div>;
}
