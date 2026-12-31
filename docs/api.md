# API

Interactive documentation is at `/api/docs` while the server runs. All paths start with `/api`.

- **Signed in** uses the `trinetra_session` cookie from `POST /api/session`.
- A name such as `cases.view` is a permission. The [roles table](../README.md#roles) shows who has which. The server checks it on every request.
- **Token or owner**: reports, SOS requests, video calls, problem reports and family groups made without an account return a private token once. Send it as
  `X-Case-Token`, `X-Sos-Token`, `X-Call-Token`, `X-Incident-Token` or `X-Member-Token`. Records made while signed in belong to the account and need no token.
- Errors are `{"detail": "message"}`. 401 means sign in first, 403 means the role may not do this, 429 means too many requests,
  and 503 means an outside source or a model is unavailable.

## Public

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | Everyone | Is the server up |
| GET | `/event` | Everyone | Event name, position and which options are on |
| GET | `/conditions` | Everyone | Overall risk and each source with its age |
| GET | `/crowd` | Everyone | Latest reading for each zone |
| GET | `/places` | Everyone | Places of one kind around the event |
| GET | `/search` | Everyone | Find a place by name |
| POST | `/route` | Everyone | Walking, cycling or driving routes, calmer ones first |
| GET | `/traffic/{z}/{x}/{y}.png` | Everyone | Traffic picture. 404 without a key |
| POST | `/assistant` | Everyone | Ask the assistant |

## Accounts

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/session` | Everyone | Who is signed in, or null |
| POST | `/session` | Everyone | Sign in with email and password |
| DELETE | `/session` | Everyone | Sign out |
| POST | `/account` | Everyone | Create a pilgrim account |
| PUT | `/account` | Signed in | Change name, phone, family contact and medical notes |
| PUT | `/account/password` | Signed in | Change the password and sign out other devices |
| POST | `/account/delete` | Signed in | Delete the account |
| GET | `/me` | Signed in | Own reports, requests and family |
| POST | `/me/claim` | Signed in | Add records made before signing in, with their private tokens |
| GET | `/notifications` | Signed in | Notices and the unread count |
| POST | `/notifications/read` | Signed in | Mark notices as read |

## Lost and found

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/lost-found/photo-check` | Everyone | Find the faces in a photo and rate them |
| POST | `/lost-found/cases` | Everyone | Report a missing or found person |
| GET | `/lost-found/track/{reference}` | Token or owner | Follow a report |
| DELETE | `/lost-found/track/{reference}` | Token or owner | Withdraw it and delete the photos |
| GET | `/lost-found/cases` | `cases.view` | Search reports |
| GET | `/lost-found/cases/{case_id}` | `cases.view` | One report. Contact details need `cases.review` |
| POST | `/lost-found/cases/{case_id}/tips` | `cases.view` | "I have seen this person" |
| PATCH | `/lost-found/cases/{case_id}` | `cases.review` | Notes, reunited, closed |
| POST | `/lost-found/cases/{case_id}/photos` | `cases.review` | Add a photo |
| PATCH | `/lost-found/sightings/{sighting_id}` | `cases.review` | Confirm or reject a match |

## SOS and medical

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/sos` | Everyone | Ask for help |
| GET | `/sos/{reference}` | Token or owner | Follow the request |
| DELETE | `/sos/{reference}` | Token or owner | Cancel it |
| GET | `/medical/sos` | `sos.view` | List requests |
| PATCH | `/medical/sos/{sos_id}` | `sos.manage` | Accept, send, arrive, complete or cancel |
| GET | `/medical/sos/{sos_id}/camps` | `sos.manage` | Nearest open camps with driving time and free beds |
| GET | `/medical/summary` | `sos.view` | Figures for the desk |
| GET | `/camps` | Everyone | Medical camps |
| POST, PUT, DELETE | `/camps`, `/camps/{camp_id}` | `camps.manage` | Manage camps and beds |

## Video calls

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/calls/duty` | Everyone | How many of the medical team are on duty and free |
| PUT | `/calls/duty` | `calls.answer` | Go on or off duty |
| POST | `/calls` | Everyone | Start a call. It rings for everyone on duty |
| GET | `/calls` | `sos.view` | Call list and figures |
| GET | `/calls/{reference}` | Caller or the doctor in the call | Follow the call |
| GET | `/calls/{reference}/ice` | Caller or the doctor in the call | Servers that help the two browsers connect |
| POST | `/calls/{reference}/answer` | `calls.answer` | Pick up. 409 if someone else was faster |
| POST | `/calls/{reference}/end` | Caller or the doctor in the call | Hang up |
| PATCH | `/calls/{reference}` | `calls.answer` | Write advice, or mark as called back |
| POST | `/calls/{reference}/sos` | Caller or the doctor in the call | Make an ambulance request from the call |
| WebSocket | `/calls/team` | `calls.answer` | Ringing calls, live |
| WebSocket | `/calls/{reference}/line` | Caller or the doctor in the call | State of the call and connection messages |

The first message on a line is `{"token": "..."}`, or `{}` with a session. Closing code 4001 means that the call was opened in a newer page.

## Problem reports

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/incidents` | Everyone | Report a problem, with an optional photo |
| GET | `/incidents/track/{reference}` | Token or owner | Follow the report |
| GET | `/incidents/public` | Everyone | Checked problems that matter for walking |
| GET | `/incidents` | `incidents.work` | All for managers, own and free tasks for others |
| PATCH | `/incidents/{incident_id}` | `incidents.work` | Take, assign, solve or dismiss |
| GET | `/incidents/assignees` | `incidents.manage` | Who can take a task |

## Family

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/family` | Everyone | Start a group |
| POST | `/family/{code}/join` | Everyone | Join with the code |
| GET | `/family` | Token or owner | See the group |
| PUT, DELETE | `/family/location` | Token or owner | Share a location, or stop |
| DELETE | `/family/membership` | Token or owner | Leave |

## Control room

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/alerts` | `alerts.view` | Alerts this role may see |
| PATCH | `/alerts/{alert_id}` | `alerts.manage` | Handle or resolve |
| GET | `/zones` | Everyone | Zones and assembly points |
| POST, PUT, DELETE | `/zones`, `/zones/{zone_id}` | `zones.manage` | Manage zones |
| GET | `/media/{name}` | By file | A stored picture. Each kind of picture needs its own permission |
| POST, GET | `/analysis`, `/analysis/{job_id}` | `footage.use` | Upload footage and read results |
| GET, POST, PUT, DELETE | `/cameras`, `/cameras/{camera_id}` | `footage.use` | Manage cameras |
| POST | `/cameras/{camera_id}/frame` | `footage.use` | Send one picture from a browser camera |
| GET | `/cameras/{camera_id}/preview` | `footage.use` | Latest picture with the heatmap |

## Administration

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/announcements` | Everyone | Announcements for this visitor |
| POST, DELETE | `/announcements`, `/announcements/{announcement_id}` | `announcements.manage` | Publish or remove |
| GET | `/admin/overview` | `overview.view` | Figures for the whole event |
| GET | `/admin/export/{kind}.csv` | `exports.create` | Cases, SOS, video calls or problems without names and phones |
| GET | `/admin/roles` | `users.manage` | What each role may do |
| GET, POST, PATCH | `/admin/users`, `/admin/users/{user_id}` | `users.manage` | Manage accounts |
| POST | `/admin/users/{user_id}/password` | `users.manage` | Give a temporary password |
| GET | `/admin/audit` | `audit.view` | Activity log |
| GET | `/admin/system` | `system.view` | Memory, disk, sources and keys |
