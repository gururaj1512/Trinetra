"""Database engine, session dependency and tables."""

from collections.abc import Iterator
from datetime import UTC, datetime

import numpy as np
from sqlalchemy import JSON, ForeignKey, LargeBinary, String, Text, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker
from sqlalchemy.types import DateTime, TypeDecorator

from .config import get_settings


class UtcDateTime(TypeDecorator):
    """SQLite drops time zones, so store UTC and always hand back aware datetimes."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        return value.astimezone(UTC).replace(tzinfo=None) if value.tzinfo else value

    def process_result_value(self, value, dialect):
        return value.replace(tzinfo=UTC) if value else None


class Embedding(TypeDecorator):
    """A face embedding stored as raw float32 bytes."""

    impl = LargeBinary
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else np.asarray(value, np.float32).tobytes()

    def process_result_value(self, value, dialect):
        return None if value is None else np.frombuffer(value, np.float32)


def now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    type_annotation_map = {datetime: UtcDateTime, dict: JSON, list: JSON}


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    phone: Mapped[str] = mapped_column(String(20), default="")
    password_hash: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(10), default="pilgrim")  # pilgrim | admin | medical
    created_at: Mapped[datetime] = mapped_column(default=now)


class LoginSession(Base):
    __tablename__ = "login_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime]


class Zone(Base):
    """A monitored place. visible_area_m2 is the ground area its camera sees."""

    __tablename__ = "zones"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    lat: Mapped[float]
    lon: Mapped[float]
    visible_area_m2: Mapped[float | None]
    camera_url: Mapped[str] = mapped_column(String(300), default="")  # may hold a camera password: admins only
    people: Mapped[int | None]
    density: Mapped[float | None]
    level: Mapped[str | None] = mapped_column(String(10))
    measured_at: Mapped[datetime | None]


class ZoneReading(Base):
    """Past measurements of a zone, at most one a minute, for the trend line."""

    __tablename__ = "zone_readings"
    id: Mapped[int] = mapped_column(primary_key=True)
    zone_id: Mapped[int] = mapped_column(ForeignKey("zones.id", ondelete="CASCADE"), index=True)
    people: Mapped[int]
    level: Mapped[str] = mapped_column(String(10))
    measured_at: Mapped[datetime] = mapped_column(default=now, index=True)


class Analysis(Base):
    """One uploaded photo or video and what the selected checks found in it."""

    __tablename__ = "analyses"
    id: Mapped[int] = mapped_column(primary_key=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    zone_id: Mapped[int | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"))
    filename: Mapped[str] = mapped_column(String(200))
    upload_path: Mapped[str | None] = mapped_column(String(200))
    checks: Mapped[list]
    detail: Mapped[str] = mapped_column(String(10), default="standard")
    status: Mapped[str] = mapped_column(String(10), default="queued")  # queued | running | done | failed
    progress: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None] = mapped_column(Text)
    result: Mapped[dict | None]
    recorded_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=now)
    finished_at: Mapped[datetime | None]


class Case(Base):
    """A missing person being searched for, or a found person whose family is being searched for."""

    __tablename__ = "cases"
    id: Mapped[int] = mapped_column(primary_key=True)
    reporter_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(7))  # missing | found
    name: Mapped[str] = mapped_column(String(80), default="")
    age: Mapped[int | None]
    gender: Mapped[str] = mapped_column(String(10), default="")
    clothing: Mapped[str] = mapped_column(String(200), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    place: Mapped[str] = mapped_column(String(120), default="")
    lat: Mapped[float | None]
    lon: Mapped[float | None]
    seen_at: Mapped[datetime | None]
    contact_phone: Mapped[str] = mapped_column(String(20), default="")
    status: Mapped[str] = mapped_column(String(10), default="open")  # open | located | closed
    staff_notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(default=now)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
    photos: Mapped[list["CasePhoto"]] = relationship(cascade="all, delete-orphan", lazy="selectin")
    matches: Mapped[list["Match"]] = relationship(
        cascade="all, delete-orphan", foreign_keys="Match.case_id", lazy="selectin"
    )


class CasePhoto(Base):
    __tablename__ = "case_photos"
    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"))
    file: Mapped[str] = mapped_column(String(80))
    quality: Mapped[float]
    embedding: Mapped[np.ndarray] = mapped_column(Embedding)


class SeenFace(Base):
    """A face seen in analysed footage, kept briefly so later reports can search earlier footage."""

    __tablename__ = "seen_faces"
    id: Mapped[int] = mapped_column(primary_key=True)
    analysis_id: Mapped[int | None] = mapped_column(ForeignKey("analyses.id", ondelete="CASCADE"))
    zone_id: Mapped[int | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"))
    source: Mapped[str] = mapped_column(String(200))
    file: Mapped[str] = mapped_column(String(80))
    quality: Mapped[float]
    first_second: Mapped[float]
    last_second: Mapped[float]
    seen_at: Mapped[datetime] = mapped_column(default=now, index=True)
    embedding: Mapped[np.ndarray] = mapped_column(Embedding)


class Match(Base):
    """A possible match for a case: either a face seen in footage, or a case of the opposite kind."""

    __tablename__ = "matches"
    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    other_case_id: Mapped[int | None] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"))
    seen_face_id: Mapped[int | None]
    zone_id: Mapped[int | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"))
    source: Mapped[str] = mapped_column(String(200), default="")
    file: Mapped[str] = mapped_column(String(80), default="")
    score: Mapped[float]
    strength: Mapped[str] = mapped_column(String(10))  # strong | possible | details
    first_second: Mapped[float | None]
    last_second: Mapped[float | None]
    seen_at: Mapped[datetime]
    decision: Mapped[str] = mapped_column(String(10), default="pending")  # pending | confirmed | rejected
    created_at: Mapped[datetime] = mapped_column(default=now)


class FamilyGroup(Base):
    __tablename__ = "family_groups"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    code: Mapped[str] = mapped_column(String(10), unique=True)
    alert_distance_m: Mapped[int] = mapped_column(default=500)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))


class FamilyMember(Base):
    __tablename__ = "family_members"
    group_id: Mapped[int] = mapped_column(ForeignKey("family_groups.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class Location(Base):
    """Only the latest position of a user is kept."""

    __tablename__ = "locations"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    lat: Mapped[float]
    lon: Mapped[float]
    accuracy_m: Mapped[float | None]
    updated_at: Mapped[datetime] = mapped_column(default=now)


class Ambulance(Base):
    __tablename__ = "ambulances"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True)
    phone: Mapped[str] = mapped_column(String(20), default="")
    lat: Mapped[float | None]
    lon: Mapped[float | None]
    located_at: Mapped[datetime | None]
    active: Mapped[bool] = mapped_column(default=True)


class MedicalRequest(Base):
    __tablename__ = "medical_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    ambulance_id: Mapped[int | None] = mapped_column(ForeignKey("ambulances.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(30))
    description: Mapped[str] = mapped_column(Text, default="")
    phone: Mapped[str] = mapped_column(String(20), default="")
    lat: Mapped[float]
    lon: Mapped[float]
    # pending | assigned | en_route | arrived | completed | cancelled
    status: Mapped[str] = mapped_column(String(10), default="pending")
    history: Mapped[list] = mapped_column(default=list)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Alert(Base):
    """A notice for one user (user_id) or for everyone with a role (audience)."""

    __tablename__ = "alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    audience: Mapped[str | None] = mapped_column(String(10))  # admin | medical | everyone
    kind: Mapped[str] = mapped_column(String(20))
    severity: Mapped[str] = mapped_column(String(10))  # info | warning | critical
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str] = mapped_column(String(120), default="")
    acknowledged: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(default=now, index=True)


class Advisory(Base):
    """A road closure, diversion or notice that staff place on the map."""

    __tablename__ = "advisories"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))  # closure | diversion | notice
    title: Mapped[str] = mapped_column(String(120))
    lat: Mapped[float]
    lon: Mapped[float]
    created_at: Mapped[datetime] = mapped_column(default=now)


settings = get_settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
_sqlite = settings.db_url.startswith("sqlite")
engine = create_engine(settings.db_url, connect_args={"check_same_thread": False} if _sqlite else {})
SessionLocal = sessionmaker(engine, expire_on_commit=False)

if _sqlite:

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA busy_timeout=5000")


def get_db() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session
