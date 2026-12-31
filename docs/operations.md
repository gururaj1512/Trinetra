# Setup, settings and privacy

## Setup

`scripts/setup.sh` creates `.env`, a Python environment, downloads the models and builds the web app. It is safe to run again.
Disk use is about 410 MB for models, 300 MB for Python packages and 200 MB for `web/node_modules`, which you may delete after the build.

## Develop

```bash
scripts/dev.sh --demo
```

This starts the server with automatic restart and the web page with live updates at <http://localhost:5174>.
`--demo` uses a separate database in `backend/data/demo` with invented records and one account per role. Leave it out to use your own data.

| File | Purpose |
| --- | --- |
| `.env` | Your settings and keys. Made by setup from `.env.example`, never committed |
| `mobile/.env` | The mobile app's own keys, from `mobile/.env.example` |
| `.python-version`, `.nvmrc` | The versions that the automatic checks use |
| `.editorconfig`, `.vscode/` | Formatting, debugging and suggested extensions. "Trinetra" in the Run menu starts both parts |
| `.github/workflows/checks.yml` | Runs every check on GitHub for each pull request, free for public repositories |

`scripts/check.sh` runs the same checks on your computer.

## Accounts

The first start creates one administrator from `TRINETRA_ADMIN_EMAIL` and `TRINETRA_ADMIN_PASSWORD` in `.env`. After that, accounts are managed on the
website under **People and roles**. Changing `.env` later does not change the account.

| Command, in `backend/` | Purpose |
| --- | --- |
| `.venv/bin/python -m app.manage create-user --name "Asha" --email asha@example.org --role medical` | Add someone. Roles: `pilgrim`, `volunteer`, `medical`, `control`, `admin` |
| `.venv/bin/python -m app.manage reset-password --email asha@example.org` | Set a new password and sign the person out everywhere |
| `.venv/bin/python -m app.manage check-keys` | Test the optional API keys |
| `.venv/bin/python -m app.seed_demo` | Add invented records and one account per role. `--remove` deletes them |

Coming from the version with two shared passwords: the administrator password from your `.env` keeps working with the email
`admin@trinetra.local`. The medical password does not. Create an account for each person instead.

## Settings

The full list, with defaults, is in `backend/app/config.py`. Prefix each name with `TRINETRA_`.

| Setting | Default | Meaning |
| --- | --- | --- |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `admin@trinetra.local`, empty | The first administrator. No password, no account |
| `ALLOW_REGISTRATION` | true | Lets visitors create a pilgrim account |
| `SESSION_HOURS` | 12 | How long a sign-in lasts |
| `SECURE_COOKIES` | false | Set to true behind HTTPS |
| `DEMO_MODE` | false | For public demonstrations. Shows a notice on every page and deletes what visitors enter after about a day |
| `GEMINI_API_KEY`, `TOMTOM_API_KEY` | empty | Optional extras, see [API keys](api-keys.md) |
| `GEMINI_MODEL` | `gemini-flash-lite-latest` | A slower model makes visitors wait. The app gives up after 8 seconds |
| `STUN_URLS` | Cloudflare's free server | Tells each browser its public address for video calls |
| `TURN_HOST`, `TURN_SECRET` | empty | Your own relay for video calls. The server setup script fills them in |
| `EVENT_NAME`, `EVENT_LAT`, `EVENT_LON` | Mahakumbh, Prayagraj | Move the event. Then also set `RIVER_LAT` and `RIVER_LON` |
| `INFERENCE_THREADS` | 2 | CPU threads for models |
| `MODEL_IDLE_SECONDS` | 180 | Free model memory after this long without use |
| `MAX_FRAMES_PER_JOB` | 60 | Moments checked per video |
| `CAMERA_INTERVAL_SECONDS` | 5 | Time between camera pictures |
| `MEDIA_RETENTION_HOURS` | 24 | Keeps results, alert pictures and family locations |
| `CLOSED_CASE_RETENTION_DAYS` | 7 | Keeps closed lost and found reports, and photos of solved problems |

To use less memory, turn off the weapons and fire checks. Those two models are the largest after crowd counting.

Uploads and cameras share one vision process, one picture at a time. With several busy cameras, an uploaded video takes longer.

## External services

Every service is free and needs no key, except the two optional ones. The list, with terms, is in [API keys](api-keys.md#services-that-need-no-key).
Google Translate loads only after a visitor picks a language.

For a real event, run your own tile, search and routing servers. Search, places and routing addresses are settings. The map address is in `web/src/lib/offline.ts`.

## Deployment

See [deployment](deployment.md) for a public server with HTTPS, step by step, and for memory needs.

## Privacy

- Face comparison runs on your own server. Photos are not sent anywhere.
- Raw footage is deleted straight after analysis. The busiest frame, its heatmap and marked frames are kept for 24 hours and can show faces.
- Reporters must agree before photos are used, and can withdraw at any time.
- The control room and administrators see reports with contact details. Volunteers see open reports without the reporter's name and phone number.
- Families see confirmed matches, never another person's contact details.
- Video calls are encrypted between the two browsers and never recorded. The call list keeps the reason, notes, advice, phone number and place for 30 days. The two sides can see each other's network address, and so can the STUN server, which is Cloudflare's unless you run the relay.
- Passwords are stored as scrypt hashes. A sign-in is a random token, and only its hash is stored.
- People can delete their account themselves. Their lost and found reports and family membership go with it. SOS requests, video calls and problem reports stay as records without the account. Closed SOS requests and calls are deleted after 30 days.
- The activity log records who changed what for 90 days. It holds no photos or medical notes.
- Route requests send two locations to the routing service. They are not stored or logged here.
- The database is not encrypted. Protect the disk it is on.

## Problems

| Symptom | Fix |
| --- | --- |
| Sign-in refused | Use the email and password from `.env` for the first administrator. Forgotten: `python -m app.manage reset-password` |
| "Too many attempts" | Wait 5 minutes. This slows down password guessing |
| "Model is not installed" | Run `.venv/bin/python -m app.vision.models` in `backend/` |
| No location or camera | Use `localhost` or HTTPS, and allow it in the browser |
| A video call rings but stays on "Connecting" | One of the networks blocks direct video. Set up the relay, see [deployment](deployment.md#video-calls) |
| Places or routes unavailable | The public servers may be busy. Try again after a minute |
