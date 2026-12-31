"""Trinetra: one process that serves the API, the analysis workers and the web app."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from . import db
from .config import REPO_DIR, get_settings
from .routers import (
    accounts,
    admin,
    announcements,
    calls,
    family,
    footage,
    incidents,
    lost_found,
    medical,
    public,
    staff,
)
from .services import accounts as account_service
from .services import calls as call_service
from .services import cameras, housekeeping, jobs, places
from .services.http_cache import SourceUnavailable
from .vision.models import missing_models
from .vision.runtime import ModelMissingError
from .vision.worker import worker as vision

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # its request lines can contain locations
logger = logging.getLogger(__name__)
WEB_DIR = REPO_DIR / "web" / "dist"


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    places.seed_zones()
    if missing := missing_models():
        logger.warning("models not installed: %s. Run: python -m app.vision.models", ", ".join(missing))
    if not account_service.ensure_admin():
        logger.warning("there is no administrator: set TRINETRA_ADMIN_PASSWORD, or run python -m app.manage")
    workers = (jobs, cameras, housekeeping, call_service)
    for worker in workers:
        worker.start()
    yield
    for worker in workers:
        worker.stop()
    vision.stop()


app = FastAPI(title="Trinetra API", version="2.0.0", lifespan=lifespan,
              docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
app.add_middleware(
    CORSMiddleware, allow_origins=get_settings().cors_origins, allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"],
)


@app.exception_handler(SourceUnavailable)
@app.exception_handler(ModelMissingError)
async def unavailable(_: Request, error: Exception) -> JSONResponse:
    return JSONResponse({"detail": str(error)}, status_code=503)


for module in (public, accounts, staff, footage, lost_found, medical, calls, family, incidents, announcements, admin):
    app.include_router(module.router)


@app.get("/{path:path}", include_in_schema=False)
def web_app(path: str) -> FileResponse:
    """Serve the built web app, so production needs a single process."""
    if path.startswith("api/"):
        raise HTTPException(404, "Not found")
    file = (WEB_DIR / path).resolve()
    if path and file.is_relative_to(WEB_DIR.resolve()) and file.is_file():
        return FileResponse(file)
    index = WEB_DIR / "index.html"
    if not index.exists():
        raise HTTPException(404, "The web app is not built. Run: npm run build in web/")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
