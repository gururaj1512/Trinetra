# API

Interactive documentation is at `/api/docs` while the server runs. All paths start with `/api`.

- **Staff** endpoints use the session cookie from `POST /api/session`. *Medical* means the medical team or control room. *Admin* means the control room only.
- Reports, SOS requests and family groups use a private token returned once, sent as `X-Case-Token`, `X-Sos-Token` or `X-Member-Token`.
- Errors are `{"detail": "message"}`. Status 503 means an outside source or a model is unavailable, and 429 means too many requests.

## Public

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | Public | Health |
| GET | `/event` | Public | Event |
| GET | `/conditions` | Public | Get conditions |
| GET | `/crowd` | Public | Get crowd |
| GET | `/places` | Public | Get places |
| GET | `/search` | Public | Search |
| POST | `/route` | Public | Route |
| POST | `/assistant` | Public | Ask |

## Staff

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/session` | Public | Sign in |
| GET | `/session` | Public | Session |
| DELETE | `/session` | Public | Sign out |
| GET | `/alerts` | Medical | Alerts |
| PATCH | `/alerts/{alert_id}` | Medical | Update alert |
| GET | `/zones` | Public | Zones |
| POST | `/zones` | Admin | Create zone |
| PUT | `/zones/{zone_id}` | Admin | Update zone |
| DELETE | `/zones/{zone_id}` | Admin | Delete zone |
| GET | `/media/{name:path}` | Admin | Media |

## Footage

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/analysis` | Admin | Start analysis |
| GET | `/analysis` | Admin | List analyses |
| GET | `/analysis/{job_id}` | Admin | Get analysis |
| GET | `/cameras` | Admin | List cameras |
| POST | `/cameras` | Admin | Create camera |
| PUT | `/cameras/{camera_id}` | Admin | Update camera |
| DELETE | `/cameras/{camera_id}` | Admin | Delete camera |
| POST | `/cameras/{camera_id}/frame` | Admin | Push frame |
| GET | `/cameras/{camera_id}/preview` | Admin | Camera preview |

## Lost and found

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/lost-found/photo-check` | Public | Check photo |
| POST | `/lost-found/cases` | Public | Create case |
| GET | `/lost-found/track/{reference}` | Token | Track |
| DELETE | `/lost-found/track/{reference}` | Token | Withdraw |
| GET | `/lost-found/cases` | Admin | List cases |
| GET | `/lost-found/cases/{case_id}` | Admin | Get case |
| PATCH | `/lost-found/cases/{case_id}` | Admin | Update case |
| POST | `/lost-found/cases/{case_id}/photos` | Admin | Add photo |
| PATCH | `/lost-found/sightings/{sighting_id}` | Admin | Review |

## Medical

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/sos` | Public | Create sos |
| GET | `/sos/{reference}` | Token | Track sos |
| DELETE | `/sos/{reference}` | Token | Cancel sos |
| GET | `/medical/sos` | Medical | List sos |
| PATCH | `/medical/sos/{sos_id}` | Medical | Update sos |
| GET | `/medical/summary` | Medical | Summary |
| GET | `/camps` | Public | Camps |
| POST | `/camps` | Medical | Create camp |
| PUT | `/camps/{camp_id}` | Medical | Update camp |
| DELETE | `/camps/{camp_id}` | Medical | Delete camp |

## Family

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/family` | Public | Create |
| POST | `/family/{code}/join` | Public | Join |
| GET | `/family` | Token | View |
| PUT | `/family/location` | Token | Share |
| DELETE | `/family/location` | Token | Stop sharing |
| DELETE | `/family/membership` | Token | Leave |

