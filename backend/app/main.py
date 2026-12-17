import logging
from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from .config import settings
from .core.exceptions import register_exception_handlers
from .database import SessionLocal, ensure_schema
from .middleware.auth import verify_supabase_or_local_jwt
from .models import ApiErrorLog
from .routes import admin, ai, auth, recordings, upscaler
from .services.admin_seed import seed_initial_admin

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        ensure_schema()
        with SessionLocal() as db:
            seed_initial_admin(db)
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


@app.middleware("http")
async def log_server_errors(request: Request, call_next):
    try:
        response = await call_next(request)
        if response.status_code >= 500:
            try:
                with SessionLocal() as db:
                    db.add(
                        ApiErrorLog(
                            method=request.method[:10],
                            path=request.url.path[:255],
                            status_code=response.status_code,
                            detail=f"HTTP {response.status_code}",
                        )
                    )
                    db.commit()
            except Exception:
                pass
        return response
    except Exception as exc:
        try:
            with SessionLocal() as db:
                db.add(
                    ApiErrorLog(
                        method=request.method[:10],
                        path=request.url.path[:255],
                        status_code=500,
                        detail=str(exc)[:255],
                    )
                )
                db.commit()
        except Exception:
            pass
        raise


app.include_router(auth.router)
app.include_router(recordings.router)
app.include_router(ai.router)
app.include_router(admin.router)
app.include_router(upscaler.router)


@app.get("/health")
@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/auth/verify")
def verify_token(user_id=Depends(verify_supabase_or_local_jwt)):
    return {"authenticated": True, "user_id": str(user_id)}
