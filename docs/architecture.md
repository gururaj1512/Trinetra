# Architecture

## Layout

```text
backend/app/
  main.py          starts the API, the workers and the web app
  config.py        every setting
  permissions.py   the only link between roles and permissions
  security.py      passwords, sessions, permission checks, tokens, rate limits
  db.py            SQLite tables and helpers
  manage.py        commands for accounts and keys
  seed_demo.py     invented records for development
  routers/         HTTP endpoints, one file per area
  services/        matching, analysis, cameras, conditions, warnings, places, assistant
  vision/          models and the helper process that runs them
backend/tests/     tests and openly licensed photos
web/src/
  pages/           one file per page, staff pages for administrators in admin/
  components/ui/   buttons, cards, forms, dialogs, tabs and tables used by every page
  components/      layout, map and forms built from them
  lib/             API client, session, navigation, theme
mobile/            the first version's phone app, not connected to this server
scripts/           setup, start, develop and check
deploy/            server setup
```

## Choices

| Choice | Reason |
| --- | --- |
| One server process | Seven services each loaded their own libraries and models |
| Separate vision process | Ending it returns all model memory. A crash in a model does not stop the site |
| SQLite | Nothing to install or keep running. Suits one server |
| ONNX Runtime | Runs every model without PyTorch or TensorFlow, saving gigabytes of disk |
| One job at a time | Keeps memory and heat predictable on a small computer |
| Sessions in the database | An administrator can end a sign-in at once, and roles change without signing in again |
| Passwords hashed on one thread | Each hash needs 16 MB on purpose. 12 sign-ins at once now add 20 MB instead of 130 MB |
| Video directly between browsers (WebRTC) | The server passes on a few short messages and never carries or stores the video |
| Radix UI and Tailwind CSS | Accessible dialogs, menus and tabs, with one set of colours for light and dark |

Because state lives in one process and one file, run one server only. Several servers would need PostgreSQL and a shared queue.

## Roles

Every endpoint names one permission, and `permissions.py` says which roles have it. The web app asks the server for the
person's permissions, so the menu shows only pages that the server would allow. A test tries one address for each permission with every role.

```mermaid
flowchart LR
  R[Request] --> S{Valid session?}
  S -- no --> P{Public page or private token?}
  P -- yes --> A[Answer]
  P -- no --> E401[401 Sign in]
  S -- yes --> M{Role has the permission?}
  M -- yes --> A
  M -- no --> E403[403 Not part of your role]
```

## From a problem to a solution

```mermaid
sequenceDiagram
  actor Pilgrim
  participant Trinetra
  actor Control as Control room
  actor Volunteer
  Pilgrim->>Trinetra: Dry tap, with place and photo
  Trinetra->>Control: Alert
  Control->>Trinetra: It is real, give it to a volunteer
  Trinetra->>Volunteer: Notice: new task
  Trinetra->>Pilgrim: Notice: being handled
  Volunteer->>Trinetra: Solved
  Trinetra->>Pilgrim: Notice: solved
```

## An emergency video call

```mermaid
sequenceDiagram
  actor Caller as Patient or volunteer
  participant Trinetra
  actor A as Doctor A
  actor B as Doctor B
  Caller->>Trinetra: Start the call
  par rings for everyone on duty and free
    Trinetra->>A: Incoming call
  and
    Trinetra->>B: Incoming call
  end
  A->>Trinetra: Pick up
  B->>Trinetra: Pick up, a moment later
  Trinetra->>A: The call is yours
  Trinetra->>B: Doctor A already took this call
  Caller->>Trinetra: Connection offer
  Trinetra->>A: Connection offer
  A->>Trinetra: Connection answer
  Trinetra->>Caller: Connection answer
  Caller<<->>A: Picture and sound, encrypted, directly or through the relay
```

Ringing and connection messages travel over WebSockets, and who is connected is kept in memory. The call itself is a row in the database.
Picking up is one database update that succeeds only while the call still rings, so two people can never both get it.

| Situation | What happens |
| --- | --- |
| Nobody picks up | Missed after 60 seconds, or after 3 minutes while everyone on duty is in another call. When somebody becomes free, a waiting call rings for a full minute |
| The caller closes the page while it rings | The call ends after 20 seconds |
| The connection breaks during the call | It reconnects by itself. The call ends when one side is gone for 60 seconds |
| The server restarts | Browsers reconnect, and the call goes on |

## Official warnings

Every 15 minutes the server reads the public list of the SACHET system of India's National Disaster Management Authority.
Each warning is an XML file with a map outline, and only warnings whose outline contains the event are shown.
An update can keep the number of the warning it changes, so current warnings are read again every time, and old ones when their entry in the list changes.
If the last complete check is too old, the page says that warnings could not be checked. It never says "no warnings" without having looked.

## Footage

```mermaid
sequenceDiagram
  participant Staff
  participant API
  participant Queue
  participant Vision
  participant DB
  Staff->>API: Upload video
  API->>Queue: Save file and add job
  API-->>Staff: Job id
  loop Up to 60 moments across the video
    Queue->>Vision: Frame and chosen checks
    Vision-->>Queue: People, weapons, fire, faces
  end
  Queue->>DB: Result, sightings and alerts
  Queue->>Queue: Delete the raw video
  Staff->>API: Poll for progress and result
```

Long videos are sampled more sparsely, so any upload costs about the same. When missing people are searched for, faces are checked more often than the rest.

## A lost person report

```mermaid
stateDiagram-v2
  [*] --> Open: photo with a clear face
  Open --> Open: possible match, staff confirm or reject
  Open --> Reunited: staff
  Open --> Closed: staff
  Open --> Withdrawn: reporter, photos deleted at once
  Reunited --> Deleted: after 7 days
  Closed --> Deleted: after 7 days
  Withdrawn --> Deleted: after 7 days
  Deleted --> [*]
```

## Main tables

```mermaid
erDiagram
  ZONES ||--o{ CAMERAS : contains
  ZONES ||--o{ READINGS : measures
  CASES ||--|{ CASE_PHOTOS : has
  CASES ||--o{ SIGHTINGS : receives
  CAMERAS ||--o{ SIGHTINGS : records
  FAMILIES ||--|{ MEMBERS : has
  USERS ||--o{ SESSIONS : "signs in"
  USERS |o--o{ CASES : reports
  USERS |o--o{ SOS : requests
  USERS |o--o{ CALLS : "starts or answers"
  CALLS |o--o| SOS : "leads to"
  USERS |o--o{ INCIDENTS : "reports or solves"
  USERS ||--o{ NOTIFICATIONS : receives
```
