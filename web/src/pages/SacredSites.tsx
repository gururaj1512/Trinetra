import { Navigation } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, Loading, Notice, Page, Tag } from '../components/ui';
import type { Place } from '../lib/api';
import { useApi } from '../lib/hooks';

export default function SacredSites() {
  const temples = useApi<Place[]>('/places?category=worship');
  const ghats = useApi<Place[]>('/places?category=ghat');
  const [text, setText] = useState('');
  const [kind, setKind] = useState('all');
  const all = [
    ...(ghats.data ?? []),
    ...(temples.data ?? []).filter((t) => !ghats.data?.some((g) => g.id === t.id)),
  ].sort((a, b) => a.distance_km - b.distance_km);
  const wanted = text.trim().toLowerCase();
  const shown = all.filter((p) => (kind === 'all' || p.category === kind)
    && [p.name, p.local_name, p.deity, p.religion, p.address].some((v) => v?.toLowerCase().includes(wanted)));
  const error = temples.error ?? ghats.error;
  return (
    <Page title="Sacred sites" lead="Temples, ghats and other places of worship within 6 km of the Sangam, nearest first.">
      <div className="mb-5 flex flex-wrap gap-3">
        <input className="field max-w-sm" type="search" aria-label="Search sacred sites" placeholder="Search by name or deity" value={text} onChange={(e) => setText(e.target.value)} />
        <select className="field max-w-48" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="all">All places</option><option value="worship">Places of worship</option><option value="ghat">Ghats</option>
        </select>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {(temples.loading || ghats.loading) && <Loading />}
      {!temples.loading && !ghats.loading && shown.length === 0 && !error && <Empty>No place matches. Try a shorter word.</Empty>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{shown.map((p) => (
        <li key={p.id} className="flex flex-col rounded-xl border border-saffron-100 bg-white p-4 shadow-sacred">
          <h2 className="font-semibold">{p.name}</h2>
          {p.local_name && <p className="text-sm text-stone-600">{p.local_name}</p>}
          <div className="my-2 flex flex-wrap gap-1.5"><Tag>{p.category === 'ghat' ? 'Ghat' : p.religion ?? 'Place of worship'}</Tag>{p.deity && <Tag>{p.deity}</Tag>}<Tag>{p.distance_km} km</Tag></div>
          {p.hours && <p className="text-sm">Open: {p.hours}</p>}
          <Link className="btn btn-secondary mt-auto" to={`/map?to=${p.lat},${p.lon}&name=${encodeURIComponent(p.name ?? '')}`}><Navigation size={16} aria-hidden /> Directions</Link>
        </li>))}</ul>
      <p className="mt-6 text-xs text-stone-600">Data from OpenStreetMap contributors. Opening hours may be missing or out of date.</p>
    </Page>
  );
}
