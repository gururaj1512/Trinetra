import 'maplibre-gl/dist/maplibre-gl.css';
import '@maplibre/maplibre-gl-leaflet';
import L from 'leaflet';
import * as maplibre from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import { MAP_CREDIT, MAP_STYLE } from '../../lib/offline';

maplibre.setWorkerUrl(workerUrl);

/** The OpenFreeMap base map. Its files are small vector tiles that may be saved for use without a connection. */
export default function BaseMap() {
  const map = useMap();
  useEffect(() => {
    const layer = L.maplibreGL({ style: MAP_STYLE, attributionControl: false });
    layer.addTo(map);
    map.attributionControl.addAttribution(MAP_CREDIT);
    return () => {
      map.attributionControl.removeAttribution(MAP_CREDIT);
      layer.remove();
    };
  }, [map]);
  return null;
}
