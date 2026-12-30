import { LocateFixed } from 'lucide-react';
import { useMemo } from 'react';
import { whereAmI, type Spot } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import { usePlaces } from '../lib/places.ts';
import { MapView } from './MapView.tsx';
import { Button, ErrorNote, useAction } from './ui.tsx';

/** Choose a spot by device location or by pressing the map. */
export function PlacePicker({ value, onChange }: { value: Spot | null; onChange: (spot: Spot) => void }) {
  const { t } = useI18n();
  const { event } = usePlaces();
  const { busy, error, run } = useAction();
  const markers = useMemo(
    () => (value ? [{ ...value, id: 'spot', label: t('Chosen place'), colour: 'me' as const, named: true }] : []),
    [value, t],
  );
  return (
    <div className="space-y-2">
      <Button look="plain" busy={busy} onClick={() => run(async () => onChange(await whereAmI()))}>
        <LocateFixed className="size-4" aria-hidden /> {t('Use my location')}
      </Button>
      <p className="text-sm text-stone-600">{t('Or press the place on the map.')}</p>
      <ErrorNote message={error && t(error)} />
      <MapView label={t('Choose a place')} className="h-64" centre={value ?? event} markers={markers} onPick={onChange} />
    </div>
  );
}
