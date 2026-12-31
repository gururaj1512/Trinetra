# API keys

**Trinetra runs without any key.** Two optional keys add extras to the web app. The mobile app is separate and needs more.
All terms below were checked in December 2026. They change, so follow the links before you rely on them.

| Key | Used by | Without it | Cost | Card needed |
| --- | --- | --- | --- | --- |
| [Google Gemini](#google-gemini) | Web app | The assistant answers in English and Hindi from built-in answers | Free tier | No |
| [TomTom](#tomtom) | Web app | The Traffic button is not shown | Free tier, 200,000 map tiles a month | No |
| [Firebase](#firebase) | Mobile app | The app cannot sign in | Free Spark plan | No |
| [Cloudinary](#cloudinary) | Mobile app | No photo uploads | Free plan | No |
| [OpenRouteService](#openrouteservice) | Mobile app | No ambulance route | Free account | No |
| [Google Maps](#google-maps) | Mobile app | No map on Android, no hospital search | Free monthly use, then paid | **Yes**, billing must be on |

## Rules for every key

- Put keys in `.env` (web) or `mobile/.env` (mobile). Git ignores both files. Never put a key in code, a screenshot or a chat.
- Make a separate key for each project, and restrict it where the service allows.
- If a key was ever committed, revoke it. Deleting it from the code is not enough, because the Git history keeps it.
- After a change, restart the server and test the web keys:

  ```bash
  cd backend && .venv/bin/python -m app.manage check-keys
  ```

  The command says "works", "refused", "too slow" or "not set". It never prints a key. The admin page **System status** shows which keys are set.

## Web app

### Google Gemini

Lets the assistant answer free questions in 11 languages. The facts still come from Trinetra's own data.

1. Open <https://aistudio.google.com/apikey> and sign in with a Google account.
2. Copy the key that was made for you, or choose **Create API key**.
3. Set `TRINETRA_GEMINI_API_KEY` in `.env`.

The free tier has daily limits and needs no billing account ([billing](https://ai.google.dev/gemini-api/docs/billing)).
Google may use free-tier questions to improve its products ([pricing](https://ai.google.dev/gemini-api/docs/pricing)),
so tell visitors not to type private details. A message that looks like an emergency gets the fixed answer at once and is not sent, also not
with a later question. Details that follow it, such as an age or an illness, stay here too. The app finds emergencies with word lists in all 11 languages. They miss some, and native speakers have not checked them yet.

The default model is `gemini-flash-lite-latest`, because it answers in a few seconds. Bigger models often need longer than the 8 seconds
the app waits, and visitors then get the built-in answer. To try another one, set `TRINETRA_GEMINI_MODEL`.

### TomTom

Shows live traffic colours on the map.

1. Create an account at <https://developer.tomtom.com/> without a card.
2. Open the dashboard, then **Keys**. Use the first key or create one with the Traffic API switched on.
3. Set `TRINETRA_TOMTOM_API_KEY` in `.env`.

The free allowance is on the [pricing page](https://docs.tomtom.com/pricing). The server asks for the pictures itself, so the key never reaches
a browser. It stops at 6,000 pictures a day and only serves the area around the event.

## Services that need no key

| Service | Used for | Terms to know |
| --- | --- | --- |
| [Open-Meteo](https://open-meteo.com/en/terms) | Weather, air quality, river flow | Non-commercial use, under 10,000 requests a day, CC BY 4.0 |
| [SACHET, NDMA India](https://sachet.ndma.gov.in/) | Official warnings | Public feed |
| [USGS](https://earthquake.usgs.gov/fdsnws/event/1/) | Earthquakes | Public domain |
| [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) | Daily satellite picture | Open, credit NASA |
| [OpenFreeMap](https://openfreemap.org/) | Base map | Open, credit OpenStreetMap |
| [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/) | Finding a browser's public address for video calls | Free and unlimited. Sees the address, never the call |
| Nominatim, Overpass, FOSSGIS routing | Search, places, routes | Shared servers with fair-use limits |

The server saves every answer for a while, so one hundred visitors cause no more requests than one.

## Mobile app

The mobile app is the first version's app. It is not connected to the new server. Copy `mobile/.env.example` to `mobile/.env`.
Everything in that file ends up inside the installed app, where anyone can read it, so the limits below matter.

### Firebase

1. Open <https://console.firebase.google.com/>, create a project and stay on the **Spark** plan, which asks for
   [no payment details](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans).
2. **Build > Authentication**: turn on Email/Password. **Build > Firestore Database**: create a database in *production mode*.
3. **Project settings > Your apps**: add a **Web app** and copy the six values into the `EXPO_PUBLIC_FIREBASE_...` lines.
4. Write Firestore rules before anyone uses it. This repository has none, and without good rules anyone can read the data.

### Cloudinary

1. Register at <https://cloudinary.com/users/register_free>. The free plan needs
   [no card](https://cloudinary.com/documentation/developer_onboarding_faq_free_plan).
2. Copy the **Cloud name** from the dashboard into `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME`.
3. **Settings > Upload > Upload presets**: add an *unsigned* preset, limit it to images and one folder,
   and set its name as `EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET`.

### OpenRouteService

1. Register at <https://openrouteservice.org/dev/#/signup>.
2. Create a free token and set `EXPO_PUBLIC_OPENROUTESERVICE_API_KEY`. Its daily limit is shown next to the token.

### Google Maps

Google only gives a key to a project with [billing turned on](https://developers.google.com/maps/get-started), which asks for a card.
There is a [free monthly amount](https://developers.google.com/maps/billing-and-pricing/india), and use above it is charged.
Skip this key unless you accept that. The web app does not use Google Maps at all.

1. In <https://console.cloud.google.com/>, create a project, turn on billing, and set a **budget alert**.
2. Enable *Maps SDK for Android*, *Maps SDK for iOS*, *Places API* and *Directions API*.
3. **Google Maps Platform > Keys & Credentials > Create credentials > API key**. Restrict it to those four APIs.
4. Set `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`.
