"""All settings come from environment variables (or server/.env). See .env.example."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

SERVER_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=SERVER_DIR / ".env", env_prefix="TRINETRA_", extra="ignore")

    data_dir: Path = SERVER_DIR / "data"
    model_dir: Path = SERVER_DIR / "models"
    database_url: str = ""
    web_dist: Path = SERVER_DIR.parent / "web" / "dist"

    # Accounts
    session_days: int = 7
    secure_cookies: bool = False

    # Event area. Defaults to Triveni Sangam, Prayagraj.
    event_name: str = "Mahakumbh, Prayagraj"
    event_lat: float = 25.4299
    event_lon: float = 81.8864

    # Resource limits
    vision_threads: int = 2
    model_idle_seconds: int = 120
    max_upload_mb: int = 200
    max_sampled_frames: int = 180
    sample_every_seconds: float = 1.0
    camera_interval_seconds: int = 10

    # Lost and found
    face_match_possible: float = 0.40
    face_match_strong: float = 0.55
    seen_face_hours: int = 48

    # Family tracking
    location_fresh_minutes: int = 15
    family_alert_cooldown_minutes: int = 10

    # Planning rule for staffing suggestions
    people_per_officer: int = 100
    people_per_medic: int = 500

    # Optional assistant model. Without a key the assistant answers from built-in information.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

    # Free public data providers. No keys needed.
    http_user_agent: str = "crowd-safety-app/1.0"
    weather_url: str = "https://api.open-meteo.com/v1/forecast"
    flood_url: str = "https://flood-api.open-meteo.com/v1/flood"
    earthquake_url: str = "https://earthquake.usgs.gov/fdsnws/event/1/query"
    routing_url: str = "https://routing.openstreetmap.de"
    geocoding_url: str = "https://nominatim.openstreetmap.org/search"
    overpass_url: str = "https://overpass-api.de/api/interpreter"

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{self.data_dir / 'trinetra.db'}"

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"

    @property
    def upload_dir(self) -> Path:
        return self.data_dir / "uploads"


@lru_cache
def get_settings() -> Settings:
    return Settings()
