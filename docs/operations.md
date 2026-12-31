# Setup, settings, deployment and privacy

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

Not deployed yet. `Dockerfile` packages the app as one container of about 700 MB, plus 410 MB for the models, which it
downloads on first start into `/data`. The image was built and run on Linux. `docker-compose.yml` has not been run.

Measured with a 12-second video, 2 CPUs and a hard memory limit:

| Memory limit | What works |
| --- | --- |
| 1 GB | Everything. All four footage checks together peaked at 913 MB |
| 512 MB | Pages, lost and found photos (269 MB) and, just barely, the weapon check. Crowd counting stops with an error message, and the rest of the site keeps running |

Before going public:

1. Serve it over HTTPS. Phones refuse location and camera access without it.
2. Set `TRINETRA_SECURE_COOKIES=true` and strong passwords.
3. Keep `backend/data` on storage that survives restarts.
4. Allow at least 1 GB of memory, and 2 GB for long videos or several cameras.
5. Rate limits count by network address. Behind a proxy, start uvicorn with `--proxy-headers` and trust only that proxy.
6. Get legal advice on face recognition and location data, including India's Digital Personal Data Protection Act.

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
