"""Application settings. Every value can be overridden from the environment or `.env`."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_DIR / ".env", BACKEND_DIR / ".env"),
        env_prefix="TRINETRA_",
        extra="ignore",
    )

    # Storage
    data_dir: Path = BACKEND_DIR / "data"
    max_upload_mb: int = 100
    media_retention_hours: int = 24
    closed_case_retention_days: int = 7

    # Accounts. The first start creates one admin from these, if the password is set. Later changes
    # here do nothing: the admin manages accounts on the website.
    admin_email: str = "admin@trinetra.local"
    admin_password: str = ""
    allow_registration: bool = True
    session_hours: int = 12
    secure_cookies: bool = False  # set to true when served over HTTPS
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5174"])

    # A public demonstration: shows a notice on every page and deletes what visitors enter after a day.
    demo_mode: bool = False

    # Resource limits. Defaults suit a laptop.
    inference_threads: int = 2
    model_idle_seconds: int = 180
    max_frames_per_job: int = 60
    max_frame_side: int = 1280
    camera_interval_seconds: float = 5.0
    max_queued_jobs: int = 10

    # Event location (Triveni Sangam, Prayagraj). The river point is the GloFAS
    # model cell on the main channel; the cell under the Sangam itself is dry land.
    event_name: str = "Mahakumbh, Prayagraj"
    event_lat: float = 25.4222
    event_lon: float = 81.8923
    river_lat: float = 25.375
    river_lon: float = 81.875

    # Keyless public data services
    http_user_agent: str = "crowd-safety-web/1.0"
    weather_url: str = "https://api.open-meteo.com/v1/forecast"
    flood_url: str = "https://flood-api.open-meteo.com/v1/flood"
    air_quality_url: str = "https://air-quality-api.open-meteo.com/v1/air-quality"
    warnings_url: str = "https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml"
    earthquake_url: str = "https://earthquake.usgs.gov/fdsnws/event/1/query"
    routing_url: str = "https://routing.openstreetmap.de"
    geocoding_url: str = "https://nominatim.openstreetmap.org/search"
    overpass_url: str = "https://overpass-api.de/api/interpreter"

    # Optional assistant model. Without a key the built-in assistant answers.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-flash-lite-latest"
    # Emergency video calls. The first server only tells a browser its own public address. For people on mobile
    # networks a public site also needs its own relay: see docs/deployment.md.
    stun_urls: list[str] = Field(default_factory=lambda: ["stun:stun.cloudflare.com:3478"])
    turn_host: str = ""
    turn_secret: str = ""
    # Optional live traffic colours on the map
    tomtom_api_key: str = ""

    @property
    def models_dir(self) -> Path:
        return self.data_dir / "models"

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "trinetra.db"


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    for path in (settings.models_dir, settings.media_dir, settings.uploads_dir):
        path.mkdir(parents=True, exist_ok=True)
    return settings
