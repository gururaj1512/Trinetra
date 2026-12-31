# Setup, settings and privacy

## Setup

`scripts/setup.sh` creates `.env`, a Python environment, downloads the models and builds the web app. It is safe to run again.
Disk use is about 410 MB for models, 300 MB for Python packages and 200 MB for `web/node_modules`, which you may delete after the build.

## Settings

Copy `.env.example` to `.env`, or let setup do it. The full list, with defaults, is in `backend/app/config.py`. Prefix each name with `TRINETRA_`.

| Setting | Default | Meaning |
| --- | --- | --- |
| `SECRET_KEY` | random at each start | Signs staff sessions. Set it, or staff are signed out on restart |
| `ADMIN_PASSWORD`, `MEDICAL_PASSWORD` | empty | Staff sign-in. Empty turns the role off |
| `SECURE_COOKIES` | false | Set to true behind HTTPS |
| `DEMO_MODE` | false | For public demonstrations. Shows a notice on every page and deletes reports, photos, SOS requests, family groups and alerts after about a day |
| `GEMINI_API_KEY` | empty | Optional assistant upgrade |
| `INFERENCE_THREADS` | 2 | CPU threads for models |
| `MODEL_IDLE_SECONDS` | 180 | Free model memory after this long without use |
| `MAX_FRAMES_PER_JOB` | 60 | Moments checked per video |
| `CAMERA_INTERVAL_SECONDS` | 5 | Time between camera pictures |
| `MEDIA_RETENTION_HOURS` | 24 | Keeps results, alert pictures and family locations |
| `CLOSED_CASE_RETENTION_DAYS` | 7 | Keeps closed lost and found reports |

To use less memory, turn off the weapons and fire checks. Those two models are the largest after crowd counting.

## External services

All are free and need no key. Check their terms before heavy or commercial use.

| Service | Used for |
| --- | --- |
| Open-Meteo | Weather and the GloFAS river model. Free for non-commercial use |
| USGS | Earthquakes |
| OpenFreeMap | Base map. May be saved for offline use |
| Nominatim, Overpass, FOSSGIS routing | Search, places, routes. Shared community servers with fair-use limits. Places start from a copy in `backend/app/data/places.json` |
| OpenStreetMap tiles | Base map on old phones without WebGL |
| Google Translate | Page translation, only after a visitor picks a language |
| Gemini | Only if you add a key. The free plan may use questions to improve Google's products |

For a real event, run your own tile, search and routing servers. Search, places and routing addresses are settings. The map address is in `web/src/lib/offline.ts`.

## Deployment

See [deployment](deployment.md) for a public server with HTTPS, step by step, and for memory needs.

## Privacy

- Face comparison runs on your own server. Photos are not sent anywhere.
- Raw footage is deleted straight after analysis. The busiest frame, its heatmap and marked frames are kept for 24 hours and can show faces.
- Reporters must agree before photos are used, and can withdraw at any time.
- Only control room staff can open photos. Families see confirmed matches, never another person's contact details.
- Route requests send two locations to the routing service. They are not stored or logged here.
- The database is not encrypted. Protect the disk it is on.

## Problems

| Symptom | Fix |
| --- | --- |
| Staff sign-in refused | Check the passwords in `.env`, then restart |
| "Model is not installed" | Run `.venv/bin/python -m app.vision.models` in `backend/` |
| No location or camera | Use `localhost` or HTTPS, and allow it in the browser |
| Places or routes unavailable | The public servers may be busy. Try again after a minute |
