import { Landmark, Navigation, Waves } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Chip, Empty, Input, Loading, Notice, Page } from '../components/ui';
import type { Place } from '../lib/api';
import { useApi } from '../lib/hooks';

const KINDS = [['all', 'All places'], ['worship', 'Places of worship'], ['ghat', 'Ghats']] as const;

export default function SacredSites() {
  const temples = useApi<Place[]>('/places?category=worship');
  const ghats = useApi<Place[]>('/places?category=ghat');
  const [text, setText] = useState('');
  const [kind, setKind] = useState<string>('all');
  const [limit, setLimit] = useState(24);
  const all = [
    ...(ghats.data ?? []),
    ...(temples.data ?? []).filter((t) => !ghats.data?.some((g) => g.id === t.id)),
  ].sort((a, b) => a.distance_km - b.distance_km);
  const wanted = text.trim().toLowerCase();
  const shown = all.filter((p) => (kind === 'all' || p.category === kind)
    && [p.name, p.local_name, p.deity, p.religion, p.address].some((v) => v?.toLowerCase().includes(wanted)));
  const error = temples.error ?? ghats.error;
  const loading = temples.loading || ghats.loading;
  return (
    <Page title="Sacred sites" lead="Temples, ghats and other places of worship within 6 km of the Sangam, nearest first.">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Input className="mr-2 max-w-sm" type="search" aria-label="Search sacred sites" placeholder="Search by name or deity" value={text} onChange={(e) => setText(e.target.value)} />
        {KINDS.map(([id, name]) => <Chip key={id} active={kind === id} onClick={() => setKind(id)}>{name}</Chip>)}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {loading && <Loading />}
      {!loading && shown.length === 0 && !error && <Empty icon={Landmark}>No place matches. Try a shorter word.</Empty>}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{shown.slice(0, limit).map((p) => (
        <li key={p.id} className="flex flex-col rounded-2xl border border-line bg-surface p-4 shadow-card">
          <div className="flex items-start gap-3">
            <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${p.category === 'ghat' ? 'bg-brand-soft text-brand' : 'bg-accent-soft text-accent-ink'}`}>{p.category === 'ghat' ? <Waves size={21} aria-hidden /> : <Landmark size={21} aria-hidden />}</span>
            <div className="min-w-0"><h2 className="text-xl leading-tight">{p.name}</h2>{p.local_name && p.local_name !== p.name && <p className="notranslate text-muted">{p.local_name}</p>}</div>
          </div>
          <div className="my-3 flex flex-wrap gap-1.5"><Badge tone="brand">{p.distance_km} km</Badge><Badge className="capitalize">{p.category === 'ghat' ? 'Ghat' : p.religion ?? 'Temple or shrine'}</Badge>{p.deity && <Badge>{p.deity}</Badge>}</div>
          {p.hours && <p className="mb-3 text-sm">Open: {p.hours}</p>}
          <Button asChild variant="secondary" className="mt-auto"><Link to={`/map?to=${p.lat},${p.lon}&name=${encodeURIComponent(p.name ?? '')}`}><Navigation size={16} aria-hidden /> Directions</Link></Button>
        </li>))}</ul>
      {shown.length > limit && <div className="mt-6 text-center"><Button variant="secondary" onClick={() => setLimit(limit + 24)}>Show more, {shown.length - limit} left</Button></div>}
      <p className="mt-6 text-xs text-muted">Data from OpenStreetMap contributors. Opening hours may be missing or out of date.</p>
    </Page>);
}
