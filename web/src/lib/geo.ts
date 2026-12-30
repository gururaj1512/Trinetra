export interface Spot {
  lat: number;
  lon: number;
  accuracy_m?: number;
}

const REASONS: Record<number, string> = {
  1: 'Location is blocked. Allow it in your browser settings, or pick the place on the map.',
  2: 'Your device could not find its location. Pick the place on the map instead.',
  3: 'Finding your location took too long. Try again, or pick the place on the map.',
};

const toSpot = ({ coords }: GeolocationPosition): Spot => ({
  lat: coords.latitude,
  lon: coords.longitude,
  accuracy_m: Math.round(coords.accuracy),
});

export function whereAmI(): Promise<Spot> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(REASONS[2]));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(toSpot(position)),
      (error) => reject(new Error(REASONS[error.code] ?? REASONS[2])),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
    );
  });
}

export function watchMe(onSpot: (spot: Spot) => void, onError: (message: string) => void): () => void {
  if (!navigator.geolocation) {
    onError(REASONS[2]);
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (position) => onSpot(toSpot(position)),
    (error) => onError(REASONS[error.code] ?? REASONS[2]),
    { enableHighAccuracy: true, maximumAge: 10000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** Distance in metres. */
export function metresBetween(a: Spot, b: Spot): number {
  const rad = Math.PI / 180;
  const half =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(half));
}

export const formatDistance = (metres: number) =>
  metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
