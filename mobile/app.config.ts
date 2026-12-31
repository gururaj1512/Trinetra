import type { ConfigContext, ExpoConfig } from 'expo/config';

/** Adds the Google Maps key from .env to app.json, so that no key is committed. */
export default ({ config }: ConfigContext): ExpoConfig => {
  const googleMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  return {
    ...config,
    ios: { ...config.ios, config: { googleMapsApiKey } },
    android: { ...config.android, config: { googleMaps: { apiKey: googleMapsApiKey } } },
  } as ExpoConfig;
};
