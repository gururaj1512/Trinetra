# Architecture

## Layout

```text
backend/app/
  main.py        starts the API, the workers and the web app
  config.py      every setting
  db.py          SQLite tables and helpers
  security.py    sessions, tokens, rate limits
  routers/       HTTP endpoints, one file per area
  services/      matching, analysis, cameras, conditions, places, assistant
  vision/        models and the helper process that runs them
backend/tests/   tests and openly licensed photos
web/src/
  pages/         one file per page
  components/    shared parts, such as the map and chart
  lib/           API client, session, hooks
scripts/         setup, start and check
app/             mobile app, unchanged
```

## Choices

| Choice | Reason |
| --- | --- |
| One server process | Seven services each loaded their own libraries and models |
| Separate vision process | Ending it returns all model memory. A crash in a model does not stop the site |
| SQLite | Nothing to install or keep running. Suits one server |
| ONNX Runtime | Runs every model without PyTorch or TensorFlow, saving gigabytes of disk |
| One job at a time | Keeps memory and heat predictable on a small computer |

Because state lives in one process and one file, run one server only. Several servers would need PostgreSQL and a shared queue.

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
```
