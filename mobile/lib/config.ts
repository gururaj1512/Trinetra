/**
 * Settings from .env (see .env.example). Expo copies EXPO_PUBLIC_ values into the app,
 * so restrict every key to this app in its provider's console.
 * Each name is written out in full because Expo replaces them at build time.
 */
export const config = {
  googleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '',
  openRouteServiceApiKey: process.env.EXPO_PUBLIC_OPENROUTESERVICE_API_KEY ?? '',
  cloudinaryCloudName: process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME ?? '',
  cloudinaryUploadPreset: process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET ?? '',
  faceApiUrl: process.env.EXPO_PUBLIC_FACE_API_URL ?? '',
  faceFilesUrl: process.env.EXPO_PUBLIC_FACE_FILES_URL ?? '',
  crowdApiUrl: process.env.EXPO_PUBLIC_CROWD_API_URL ?? '',
  crowdForecastApiUrl: process.env.EXPO_PUBLIC_CROWD_FORECAST_API_URL ?? '',
  securityApiUrl: process.env.EXPO_PUBLIC_SECURITY_API_URL ?? '',
  firebase: {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  },
};
