import { LocateFixed, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { locate, useAction, useEvent } from '../../lib/hooks';
import { Button } from '../ui';
import Map, { Pin, type Point } from '../map/Map';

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
        <input aria-label={label} value={text} className={cn('field', value && 'placeholder:text-ink')} placeholder={value?.name ?? 'Search a place'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
        <Button variant="secondary" size="icon" onClick={search} disabled={busy} aria-label={`Search ${label}`}><Search size={16} /></Button>
        <Button variant="secondary" size="icon" disabled={busy} aria-label={`Use my location for ${label}`}
          onClick={() => void run(async () => { const p = await locate(); pick({ name: 'My location', at: [p.lat, p.lon] }); })}>
          <LocateFixed size={16} />
        </Button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-danger-ink">{error}</p>}
      {found && (
        <ul className="mt-1 divide-y divide-line rounded-lg border border-line bg-surface text-sm">
          {found.length === 0 && <li className="p-3 text-muted">Nothing found near the event.</li>}
          {found.map((p) => (
            <li key={`${p.lat},${p.lon}`}>
              <button type="button" className="w-full p-3 text-left hover:bg-sunken" onClick={() => pick({ name: p.name, at: [p.lat, p.lon] })}>
                <b>{p.name}</b><span className="block text-muted">{p.address}</span>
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
      <p className="text-xs text-muted">{value ? `Chosen: ${value.name}` : 'You can also tap the map.'}</p>
    </div>
  );
}
