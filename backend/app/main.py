import logging
from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .config import settings
from .core.exceptions import register_exception_handlers
from .database import Base, engine
from .middleware.auth import verify_supabase_or_local_jwt
from .routes import ai, auth, recordings

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        Base.metadata.create_all(engine)
    except Exception as exc:
        logging.getLogger(__name__).warning("Database initialization skipped (%s)", exc)
    yield


app = FastAPI(title="VertexRecord API", version="2.0.0", lifespan=lifespan)
register_exception_handlers(app)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth.router)
app.include_router(recordings.router)
app.include_router(ai.router)


@app.get("/health")
@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/auth/verify")
def verify_token(user_id=Depends(verify_supabase_or_local_jwt)):
    return {"authenticated": True, "user_id": str(user_id)}
