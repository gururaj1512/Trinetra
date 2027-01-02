# Trinetra

Safety and guidance for very large gatherings, built around the Mahakumbh at Prayagraj.
Pilgrims get help, find lost people and walk calmer routes. Volunteers, medical teams and the control room see the same facts and act on them.

One small Python server runs everything. It uses only free and open services and works without any API key.

[![Checks](https://github.com/gururaj1512/Trinetra/actions/workflows/checks.yml/badge.svg)](https://github.com/gururaj1512/Trinetra/actions/workflows/checks.yml)

![Home page](docs/images/home.webp)

**Contents:** [Quick start](#quick-start) · [Roles](#roles) · [Features](#features) · [Performance](#performance) ·
[How it fits together](#how-it-fits-together) · [Limits](#limits-to-know-first) · [Documentation](#documentation)

## Quick start

You need Python 3.12, 3.13 or 3.14, Node.js 22 or newer, and about 1 GB of free disk space.

```bash
scripts/setup.sh
scripts/start.sh
```

Open <http://localhost:8000>. The first administrator is `admin@trinetra.local`, and its random password is in the new `.env` file.

To look around with invented records and one account for each role:

```bash
scripts/dev.sh --demo
```

Optional keys for a smarter assistant and live traffic are explained in [API keys](docs/api-keys.md). Both are free and need no card.

## Roles

Each person has their own account, home page and menu. The server checks the role on every request, not only in the menu.

| | Visitor or pilgrim | Volunteer | Medical team | Control room | Administrator |
| --- | :---: | :---: | :---: | :---: | :---: |
| Report a missing or found person, send an SOS, report a problem | ✓ | ✓ | ✓ | ✓ | ✓ |
| Start an emergency video call | ✓ | ✓ | ✓ | ✓ | ✓ |
| Map, conditions, family group, assistant | ✓ | ✓ | ✓ | ✓ | ✓ |
| Take and solve problems | | ✓ | ✓ | ✓ | ✓ |
| Look through open reports and add "I have seen this person" | | ✓ | | ✓ | ✓ |
| Answer video calls and SOS requests, send ambulances, manage camps | | | ✓ | | ✓ |
| Confirm matches, see contact details | | | | ✓ | ✓ |
| Cameras, footage, zones, alerts, announcements, figures | | | | ✓ | ✓ |
| Accounts, exports, activity log, system status | | | | | ✓ |

Nobody needs an account to ask for help. The control room can see SOS requests, but only the medical team and administrators answer them.

| Create an account | My space |
| --- | --- |
| ![Create an account](docs/images/login.webp) | ![My space](docs/images/account.webp) |

"My space" keeps a person's reports, requests and family group together, and a bell shows a notice when something changes.
Reports made before signing in move into the account. Only an administrator can create staff accounts.

## Features

Screenshots come from the running app with invented records. [About the pictures](#about-the-pictures).

### Lost & Found

A family reports a missing person, or a camp reports someone found, with up to four photos. If a photo shows several people, the reporter taps
the right face. The face is then compared with every open report of the other kind, uploaded footage and live cameras.

![Choosing the right face in a group photo](docs/images/faces.webp)

The control room sees possible matches side by side and decides on each one. Volunteers can add a sighting from the ground, which waits for the same check.
Families follow the report and see confirmed matches only. They can withdraw it at any time, which deletes the photos at once.

Here the missing person was found in a video of a crowd, and the full frame shows where they stand:

![Finding a person in a crowd](docs/images/review.webp)

| Measured | Result |
| --- | --- |
| Same person, different photos | Similarity 61 to 84 of 100 (5 photos of 2 people) |
| Different people | Similarity 13 or less in portraits. In a crowd photo with 62 usable faces, the closest two strangers reached 48 |
| Wrong suggestions in that crowd | 6 of 1,891 pairs of strangers would show as "possible", none as "strong" |
| Limits | "Possible" from 40, "strong" from 55. A person must confirm every match |
| Checking a photo with 7 faces | 0.04 seconds, 0.26 the first time |
| Sending a report and comparing it | 0.01 seconds with a handful of open reports |

### SOS and medical desk

A request carries a location, a phone number and the kind of help needed. The medical team accepts it, sees the nearest camps with driving time and
free beds, sends an ambulance and records each step. The person watches the progress on their phone. Phone numbers for 112, 108, 100, 101 and 1098 are always one tap away.

| On the phone | Medical desk |
| --- | --- |
| <img src="docs/images/sos-phone.webp" width="260" alt="SOS on a phone"> | ![Medical desk](docs/images/medical.webp) |

Pilgrims can store medical notes and a family contact in their profile, and choose on each SOS whether to send them.

### Video call with a doctor

Anyone can start an emergency video call, with or without an account. It rings for every medical team member who is on duty and free, at the same
moment. The first one to pick up gets the call, and it stops ringing for the others.

```mermaid
flowchart LR
  P[Patient or relative] --> C[Start the call]
  V[Volunteer next to the patient] --> C
  C --> R[Rings for every free<br/>medical team member on duty]
  R -- first to pick up --> T[Video call]
  R -- nobody within a minute --> M[Missed: number on the<br/>call-back list, ambulance offered]
  T --> A[Written advice]
  T --> S[Ambulance request<br/>on the medical desk]
```

**1. The patient calls.** They choose what is wrong and see how many of the team are free.

| Start | Ringing | In the call | Afterwards |
| --- | --- | --- | --- |
| <img src="docs/images/call-start.webp" width="200" alt="Starting a call on a phone"> | <img src="docs/images/call-ringing.webp" width="200" alt="Waiting while it rings"> | <img src="docs/images/call-patient.webp" width="200" alt="The patient sees the doctor and the advice"> | <img src="docs/images/call-after.webp" width="200" alt="Advice and ambulance after the call"> |

**2. The medical team's screens ring**, on whichever page of Trinetra they have open. Two people pressing "Pick up" together is safe: one gets the call,
and the other reads who took it.

![Incoming call](docs/images/call-incoming.webp)

**3. The doctor sees and hears the patient**, writes advice that the caller keeps, and can request an ambulance without leaving the call.

![The doctor's side of the call](docs/images/call-doctor.webp)

**4. A volunteer can go to the patient and call for them.** The phone then starts with the back camera, to show the injury.
Every open problem also has a button, "Someone is hurt: call a doctor", that starts this call with the place filled in.

| Volunteer starts | Volunteer in the call | What the doctor sees |
| --- | --- | --- |
| <img src="docs/images/call-volunteer-start.webp" width="200" alt="Volunteer starts a call"> | <img src="docs/images/call-volunteer.webp" width="200" alt="Volunteer in the call"> | ![The doctor sees the injury](docs/images/call-doctor-volunteer.webp) |

**5. Nobody is forgotten.** An unanswered call goes to the call-back list, and the caller can ask for an ambulance with one tap.
Medical team members switch "On duty for video calls" on and off themselves.

| Nobody picked up | Call list on the medical desk |
| --- | --- |
| <img src="docs/images/call-missed.webp" width="200" alt="Nobody could pick up"> | ![Call list](docs/images/call-list.webp) |

Picture and sound are encrypted and never recorded. They go directly between the two browsers, or through your own relay server when a mobile network
blocks that. A page reload or a short loss of connection does not end the call.

- The medical team must have Trinetra open in a browser. A closed page cannot ring.
- The camera works on `localhost` and over HTTPS only.
- It connects people. It does not check whether an account belongs to a real doctor, so an administrator must do that before giving the role.
- For a life in danger, call 108 or 112 first.

### Report a problem

Anyone can report a dry tap, a blocked path, a loose wire or dangerous crowding, with a place and a photo. Location data inside the photo is removed.

![Report a problem](docs/images/report.webp)

The control room checks each report, gives it to a volunteer and follows it to the end. The reporter gets a notice at every step.
Checked problems that affect walking, water and toilets appear on everybody's map. Reports about people stay private.

| Control room | Volunteer's phone |
| --- | --- |
| ![Assigning a problem](docs/images/incident.webp) | <img src="docs/images/tasks-phone.webp" width="260" alt="Volunteer tasks on a phone"> |

### Map and routes

Search, tap or use your location. Walking and cycling routes that pass zones with recent high crowding are placed lower.
Layers show hospitals, pharmacies, police, toilets, water, temples, ghats and stations from OpenStreetMap, medical camps, checked problems,
yesterday's satellite picture from NASA (often cloudy), and live traffic if a free TomTom key is set.

![Map with a route](docs/images/map.webp)

"Save the map" keeps 12 km around the event, the place lists and the last route on the device, about 15 MB. They then open without a connection.
Finding a new route still needs one.

### Family tracking

One person creates a group and shares its code. Members who share their location see each other, and get a warning when someone is farther than the chosen distance.
Position error is allowed for, so a weak GPS signal does not raise false warnings. Sharing works only while the page is open, and locations are removed after 24 hours.

![Family group](docs/images/family.webp)

### Conditions

Official warnings, weather, air quality, river flow, earthquakes and crowding each get a level. The overall level is the worst of them.
If a source cannot be reached, the page says so or shows the age of the last value. It never fills in a made-up number.

![Conditions](docs/images/conditions.webp)

| Source | What it gives | Checked again after |
| --- | --- | --- |
| SACHET, India's disaster authority | Official warnings whose area contains the event | 15 minutes |
| Open-Meteo | Weather | 10 minutes |
| Copernicus, through Open-Meteo | Air quality index (US scale), PM2.5 and PM10, now and for three days | 30 minutes |
| GloFAS | River flow near the Sangam, past and forecast | 6 hours |
| USGS | Earthquakes within 1,000 km | 10 minutes |

### Control room

Live crowd levels for each zone, open alerts and cameras. A camera is a staff member's own device or a network stream. A device sends one still picture
every five seconds, not video. Alerts are not repeated while one is open, and crowd alerts clear themselves when the crowd thins.

![Control room](docs/images/monitoring.webp)
![Cameras](docs/images/cameras.webp)

### Analyse footage

One upload runs any mix of four checks in a single pass: crowd size, weapons, fire and fighting, and missing people. The footage is deleted afterwards.

![A crowd video: two missing people found, and the crowd counted](docs/images/analysis.webp)

A possible weapon is shown with a box around it, and a person decides:

![A possible firearm](docs/images/weapons.webp)

| Check | Measured accuracy |
| --- | --- |
| Guns | Flagged in 93% of 40 photos with a gun |
| Knives and other blades | Flagged in 78% of 40 photos |
| False weapon alarms | 4% of 80 photos without a weapon |
| People in busy scenes | Wrong by 8.6 people on average, 40 photos with 17 to 84 people |
| People in quiet scenes | Wrong by about 1, 20 photos |
| Fire | 6 of 6 clear daylight photos. Fainter smoke was missed |
| Fighting | 1 of 3 photos. Experimental, do not rely on it |

These are ordinary web photos. Expect worse results from real cameras. [How this was measured](docs/models.md).

### Administration

The overview shows what is waiting for someone, how fast help is sent and how many people were reunited. Figures can be exported as CSV without names,
phone numbers or exact positions.

![Overview](docs/images/overview.webp)

| | |
| --- | --- |
| ![People and roles](docs/images/people.webp) **People and roles.** Create accounts, change roles, reset passwords, turn accounts off. | ![Announcements](docs/images/announcements.webp) **Announcements.** Tell pilgrims or staff something at the top of every page. |
| ![Activity log](docs/images/activity.webp) **Activity log.** Who changed what, for 90 days. | ![System status](docs/images/system.webp) **System status.** Memory, disk, models, and which public sources answer. |

### Sacred sites

Temples, ghats and other places of worship within 6 km of the Sangam, with search and directions. The places come from OpenStreetMap.

![Sacred sites](docs/images/sites.webp)

### Assistant, voice and languages

The assistant answers in English and Hindi from live data and opens the right page. With a free Gemini key it answers in 11 languages.
Emergency numbers are always in view. A message that looks like an emergency gets a fixed answer with 112, 108 and a video call to a doctor at once,
and is not sent to Gemini. This uses word lists that can miss something, so it does not replace calling 112.
Voice navigation and spoken answers use the browser and need microphone permission. The language menu translates pages with Google Translate,
which loads only after a language is chosen. Names, phone numbers and notes are not translated.

| Assistant in Hindi | Dark theme on a phone |
| --- | --- |
| ![Assistant](docs/images/assistant.webp) | <img src="docs/images/home-phone.webp" width="260" alt="Home page on a phone, dark theme"> |

### About the pictures

All names, reports, illnesses and phone numbers are invented and have nothing to do with the people shown, who are from stock photos.
Camera pictures and videos are still photos played as a camera feed or a video. The video calls were real ones between separate browsers.

The missing-person photos were cut from the same crowd photo that the system then searched. That makes the similarity in the pictures (97 and 98)
higher than with two different photos of a person, where 61 to 84 was measured.

- Crowd with the missing people: [Luis Quintero](https://www.pexels.com/es-es/foto/gente-multitud-muchedumbre-evento-11972899/), Pexels
- Doctors: [Oys Photography](https://www.pexels.com/photo/docto-19438558/) and [cottonbro studio](https://www.pexels.com/photo/close-up-of-a-female-doctor-with-a-stethoscope-7578810/), Pexels
- Patient: [Nishant Aneja](https://www.pexels.com/photo/man-wearing-red-turban-2385044/), Pexels
- Bandaged hand: [RDNE Stock project](https://www.pexels.com/photo/person-applying-bandage-on-another-person-s-hand-6519905/), Pexels
- Crowd at the Sangam: Gkm563, CC0
- Firearm: Evdpnl, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0), resized and placed inside a video frame

The Pexels photos are free to use under the [Pexels licence](https://www.pexels.com/license/). More about the photos in this repository: [sources](backend/tests/fixtures/SOURCES.md).

## Performance

Measured on an Apple M4 Mac with 16 GB, on the same computer, one request at a time and with a small demo database.

| Feature | Measured | Median | 95 of 100 within |
| --- | --- | --- | --- |
| Home page | HTML from the server | 0.8 ms | 0.9 ms |
| Control room | Crowd levels | 0.5 ms | 0.5 ms |
| Conditions | All sources, saved answers | 0.7 ms | 0.8 ms |
| Map | 133 hospitals, saved answer | 1.1 ms | 1.1 ms |
| Map | Walking route from the public routing server | 0.7 s | not measured |
| Problems | List for the control room | 0.9 ms | 1.0 ms |
| Administration | Overview figures | 1.1 ms | 1.2 ms |
| Lost & Found | Find and rate the faces in a group photo | 44 ms | not measured |
| Analyse footage | Count a dense crowd in one photo | 1.3 s | not measured |
| Analyse footage | All four checks on a 12-second video | 26 s | one run |

| Page load in Chrome, empty cache | Largest content visible | Size without map tiles |
| --- | --- | --- |
| Home | 76 ms | 590 KB |
| Map | 100 ms | 764 KB |

These loads are from the same computer. Over a mobile network the download size decides the time.

| Memory | |
| --- | --- |
| Server at start | 56 MB |
| After browsing | about 100 MB |
| Highest, during the video with all four checks | 1.2 GB, returned after three quiet minutes |
| Smallest server that ran every check | 1 GB, tested in Docker on Linux |

The first version needed seven services running at the same time. Several busy cameras make an uploaded video take longer, because they share one vision process.

## How it fits together

```mermaid
flowchart LR
  subgraph Browser
    P[Pilgrim pages]
    S[Staff and admin pages]
  end
  subgraph Server["One server process"]
    A[FastAPI<br/>sign-in and roles]
    J[Footage queue]
    C[Camera loop]
    L[Video call switchboard]
    H[Cleanup, conditions<br/>and warnings]
    D[(SQLite)]
  end
  V["Vision process<br/>starts on demand, exits when idle"]
  O["SACHET, Open-Meteo, GloFAS, USGS,<br/>OpenStreetMap services"]
  P --> A
  S --> A
  A --> D
  A --> L
  P <-. "call: picture and sound" .-> S
  A --> J
  J --> V
  C --> V
  A --> V
  H --> D
  A --> O
  H --> O
```

The first version ran seven separate services that did not share data. See [architecture](docs/architecture.md) for the choices behind this one.

| Part | Built with |
| --- | --- |
| Web app | React 19, TypeScript, Vite, Tailwind CSS 4, Radix UI, MapLibre and Leaflet |
| Server | Python, FastAPI, SQLite |
| Models | ONNX Runtime and OpenCV: YuNet, SFace, YOLOX, DM-Count, OWL-ViT, CLIP |
| Mobile app | Expo (React Native), from the first version. [Not connected yet](mobile/README.md) |

## Limits to know first

- Detections are hints for a person to check. They miss things and make mistakes. See the [measurements](docs/models.md).
- Trinetra shows official warnings but is not an official warning service.
- An SOS request reaches staff only if someone is watching the medical desk. In danger, call 112.
- Notices and video calls appear inside the website. Trinetra sends no email, SMS or phone push messages, so a closed page does not ring.
- The satellite picture is from the day before and shows the region, not single streets.
- It has not been used at a real event, and it is not deployed yet.

## Documentation

- [API keys](docs/api-keys.md): what is optional, what is free, and how to get each one
- [Setup, settings, accounts and privacy](docs/operations.md)
- [Architecture](docs/architecture.md)
- [API](docs/api.md)
- [Models and measured accuracy](docs/models.md)
- [Deployment](docs/deployment.md)
- [Mobile app](mobile/README.md)

## Development

| Command | Purpose |
| --- | --- |
| `scripts/dev.sh --demo` | Server and web page with live updates, and invented records |
| `scripts/check.sh` | Linters, 183 server tests, 17 web tests and the web build |

GitHub runs the same checks on every pull request.

## License

The project was published as MIT, but it has no `LICENSE` file yet. Model and data licences are listed in [models](docs/models.md).
