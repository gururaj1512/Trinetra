"""The one Trinetra server: API under /api and the built web app at /."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse

from . import events
from .config import get_settings
from .db import Base, engine
from .modules import alerts, assistant, auth, family, hazards, lost_found, maps, medical, monitoring
from .vision.models import FILES, store

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # its request lines contain map positions


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(engine)
    monitoring.worker.start()
    monitoring.cameras.start()
    yield
    monitoring.cameras.stop()
    monitoring.worker.stop()


app = FastAPI(
    title="Trinetra",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
for module in (events, auth, alerts, monitoring, lost_found, family, medical, hazards, maps, assistant):
    app.include_router(module.router, prefix="/api")


@app.exception_handler(RequestValidationError)
async def explain_invalid_input(_: Request, error: RequestValidationError) -> JSONResponse:
    """One readable sentence instead of a nested list, and never the submitted values."""
    parts = [f"{e['loc'][-1]}: {e['msg']}" for e in error.errors()]
    return JSONResponse({"detail": "Please check " + "; ".join(parts)}, status_code=422)


@app.middleware("http")
async def same_origin_only(request: Request, call_next):
    """Refuse changes sent by other websites, on top of the SameSite cookie."""
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("sec-fetch-site") == "cross-site":
        return JSONResponse({"detail": "Cross-site requests are not allowed."}, status_code=403)
    return await call_next(request)


@app.get("/api/health", tags=["system"])
def health() -> dict:
    return {
        "status": "ok",
        "models": {name: store.available(name) for name in FILES},
        "models_in_memory": store.loaded,
        "assistant_model": bool(get_settings().gemini_api_key),
    }


@app.get("/{path:path}", include_in_schema=False)
def web_app(path: str):
    """Serve the built web app, with index.html for its client-side routes."""
    dist = get_settings().web_dist.resolve()
    if path.startswith("api/"):
        return JSONResponse({"detail": "Not found."}, status_code=404)
    file = (dist / path).resolve()
    if path and file.is_relative_to(dist) and file.is_file():
        cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        return FileResponse(file, headers={"Cache-Control": cache})
    index = dist / "index.html"
    if not index.is_file():
        return JSONResponse({"detail": "The web app is not built. Run: npm run build in web/"}, status_code=404)
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
