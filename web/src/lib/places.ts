import { useData } from './api.ts';
import type { Place } from './types.ts';

interface EventInfo {
  name: string;
  lat: number;
  lon: number;
}

const DEFAULT_EVENT: EventInfo = { name: 'Mahakumbh, Prayagraj', lat: 25.4299, lon: 81.8864 };

export function usePlaces() {
  const { data } = useData<{ event: EventInfo; places: Place[] }>('/map/places');
  return { event: data?.event ?? DEFAULT_EVENT, places: data?.places ?? NONE };
}
const NONE: Place[] = [];
