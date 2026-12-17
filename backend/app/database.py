from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from .config import settings

connect_args = {"check_same_thread": False} if settings.DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(settings.DATABASE_URL, pool_pre_ping=True, connect_args=connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_schema(target_engine=None) -> None:
    """Create new tables and safely add new columns to existing tables without data loss."""
    eng = target_engine or engine
    Base.metadata.create_all(eng)
    inspector = inspect(eng)

    migrations: dict[str, list[tuple[str, str]]] = {
        "users": [
            ("status", "VARCHAR(20) NOT NULL DEFAULT 'active'"),
            ("last_login_at", "TIMESTAMPTZ NULL"),
            ("last_active_at", "TIMESTAMPTZ NULL"),
            ("login_count", "INTEGER NOT NULL DEFAULT 0"),
        ],
        "recordings": [
            ("selected_quality", "VARCHAR(20) NULL"),
            ("selected_width", "INTEGER NOT NULL DEFAULT 0"),
            ("selected_height", "INTEGER NOT NULL DEFAULT 0"),
            ("fps", "INTEGER NOT NULL DEFAULT 30"),
            ("format", "VARCHAR(20) NOT NULL DEFAULT 'webm'"),
        ],
    }

    is_sqlite = eng.dialect.name == "sqlite"
    with eng.begin() as conn:
        for table, cols in migrations.items():
            if not inspector.has_table(table):
                continue
            existing = {c["name"] for c in inspector.get_columns(table)}
            for col_name, col_def in cols:
                if col_name not in existing:
                    sql_def = col_def.replace("TIMESTAMPTZ", "DATETIME") if is_sqlite else col_def
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {sql_def}"))
