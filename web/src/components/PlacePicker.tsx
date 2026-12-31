import { LocateFixed, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { locate, useAction, useEvent } from '../lib/hooks';
import Map, { Pin, type Point } from './Map';

export interface Picked { name: string; at: Point }
const written = (at: Point) => `${at[0].toFixed(5)}, ${at[1].toFixed(5)}`;

export function PlaceSearch({ label, value, onChange }:
  { label: string; value: Picked | null; onChange: (place: Picked) => void }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ name: string; address: string; lat: number; lon: number }[] | null>(null);
  const { busy, error, run } = useAction();
  const pick = (place: Picked) => {
    onChange(place);
    setFound(null);
    setText('');
  };
  const search = () => text.trim().length > 1 && void run(async () =>
    setFound(await api(`/search?q=${encodeURIComponent(text.trim())}`)));
  return (
    <div>
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <div className="flex gap-2">
        <input className="field" aria-label={label} value={text} placeholder={value?.name ?? 'Search a place'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
        <button type="button" className="btn btn-secondary px-3" onClick={search} disabled={busy} aria-label={`Search ${label}`}><Search size={16} /></button>
        <button type="button" className="btn btn-secondary px-3" disabled={busy} aria-label={`Use my location for ${label}`}
          onClick={() => void run(async () => { const p = await locate(); pick({ name: 'My location', at: [p.lat, p.lon] }); })}>
          <LocateFixed size={16} />
        </button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-red-800">{error}</p>}
      {found && (
        <ul className="mt-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
          {found.length === 0 && <li className="p-3 text-stone-600">Nothing found near the event.</li>}
          {found.map((p) => (
            <li key={`${p.lat},${p.lon}`}>
              <button type="button" className="w-full p-3 text-left hover:bg-saffron-50" onClick={() => pick({ name: p.name, at: [p.lat, p.lon] })}>
                <b>{p.name}</b><span className="block text-stone-600">{p.address}</span>
              </button>
            </li>))}
        </ul>)}
    </div>
  );
}

/** Search, use the device position, or tap the map. */
export default function PlacePicker({ label, value, onChange }:
  { label: string; value: Picked | null; onChange: (place: Picked) => void }) {
  const event = useEvent();
  return (
    <div className="space-y-2">
      <PlaceSearch label={label} value={value} onChange={onChange} />
      <Map center={value?.at ?? [event.lat, event.lon]} fit={value ? [value.at] : []} className="h-56"
        onPick={(at) => onChange({ name: written(at), at })}>
        {value && <Pin at={value.at} />}
      </Map>
      <p className="text-xs text-stone-600">{value ? `Chosen: ${value.name}` : 'You can also tap the map.'}</p>
    </div>
  );
}
