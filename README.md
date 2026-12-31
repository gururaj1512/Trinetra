# Trinetra

Safety and guidance for very large gatherings, built around the Mahakumbh at Prayagraj.
It helps families find lost people, shows where crowds are building, finds calmer routes,
warns about weather and river conditions, and connects people in trouble with a medical team.

One small Python process serves everything. It uses only free and open services, and needs no API key.

![Home page](docs/images/home.webp)

## What it does

| For pilgrims | For staff |
| --- | --- |
| Report a missing or found person with photos | Review face matches side by side |
| Private family groups with a distance warning | Live crowd levels, alerts and cameras |
| Map, nearby help, and less crowded routes. The map can be saved for offline use | Check footage for crowds, weapons, fire and missing people |
| Temples and ghats with directions | Answer SOS requests and dispatch ambulances |
| Weather, river, earthquake and crowd risk | Manage zones, assembly points, camps and beds |
| SOS requests with live status | |
| Assistant in English and Hindi, with voice | |

See [features](docs/features.md) for screenshots and details.

## Quick start

You need Python 3.12, 3.13 or 3.14, Node.js 22 or newer, and about 1 GB of free disk space.

```bash
scripts/setup.sh
```

```bash
scripts/start.sh
```

Open <http://localhost:8000>. Setup writes random staff passwords to `.env`.

## How it fits together

```mermaid
flowchart LR
  subgraph Browser
    P[Pilgrim pages]
    S[Staff pages]
  end
  subgraph Server["One server process"]
    A[FastAPI]
    J[Footage queue]
    C[Camera loop]
    H[Cleanup and conditions]
    D[(SQLite)]
  end
  V["Vision process<br/>starts on demand, exits when idle"]
  O["Open-Meteo, GloFAS, USGS,<br/>OpenStreetMap services"]
  P --> A
  S --> A
  A --> D
  A --> J
  J --> V
  C --> V
  A --> V
  H --> D
  A --> O
  H --> O
```

The first version ran seven separate services. Measured on an Apple silicon Mac, this one uses
about 80 MB at start, 135 MB when idle after use, and up to 1.2 GB while running every check on a video.

## Documentation

- [Features and screenshots](docs/features.md)
- [Architecture](docs/architecture.md)
- [API](docs/api.md)
- [Models and measured accuracy](docs/models.md)
- [Setup, settings and privacy](docs/operations.md)
- [Deployment](docs/deployment.md)
- [Mobile app](docs/mobile-app.md), not part of this version

## Limits to know first

- Detections are hints for a person to check. They miss things and make mistakes. See the [measurements](docs/models.md).
- The conditions page is not an official warning service.
- An SOS request reaches staff only if someone is watching the medical dashboard. In danger, call 112.
- Live traffic and satellite analysis are not available, because no free source covers them.
- A saved map works without a connection, but finding a new route does not.

## Development

```bash
scripts/check.sh
```

This runs the linters, 69 backend tests, 13 web tests and the web build.
For live reload, run `backend/.venv/bin/uvicorn app.main:app --reload` in `backend/` and `npm run dev` in `web/`.

## License

The project was published as MIT, but it has no `LICENSE` file yet. Model and data licences are listed in [models](docs/models.md).
