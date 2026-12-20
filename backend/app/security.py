import uuid
from datetime import datetime, timedelta, timezone
import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from .config import settings
from .database import get_db
from .models import AdminUser, User

bearer = HTTPBearer(auto_error=False)
ADMIN_ROLES = {"super_admin", "admin", "analyst"}
ADMIN_PERMISSIONS = {
    "super_admin": {"*"},
    "admin": {
        "analytics:read",
        "recordings:analytics",
        "recordings:read",
        "resolutions:read",
        "revenue:read",
        "users:read",
        "users:manage",
        "user_activity:read",
        "subscriptions:read",
        "payments:read",
        "admin_activity:read",
        "notifications:read",
        "system:read",
        "settings:read",
        "exports:analytics",
        "exports:users",
        "exports:subscriptions",
        "exports:payments",
    },
    "analyst": {
        "analytics:read",
        "recordings:analytics",
        "resolutions:read",
        "revenue:read",
        "payments:read",
        "notifications:read",
        "exports:analytics",
        "exports:payments",
    },
}


def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt(12)).decode()


def verify_password(p: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(p.encode()[:72], hashed.encode())
    except ValueError:
        return False


def create_token(user_id: uuid.UUID) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    return jwt.encode({"sub": str(user_id), "scope": "user", "exp": exp}, settings.SECRET_KEY, algorithm="HS256")


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)
) -> User:
    err = HTTPException(401, "Session expired. Please sign in again.")
    if not creds:
        raise err
    try:
        payload = jwt.decode(creds.credentials, settings.SECRET_KEY, algorithms=["HS256"])
        if payload.get("scope") == "admin":
            raise err
        uid = uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise err
    user = db.get(User, uid)
    if not user:
        raise err
    if getattr(user, "status", "active") == "suspended":
        raise HTTPException(403, "Your account has been suspended. Please contact support.")
    now = datetime.now(timezone.utc)
    if not user.last_active_at or (now - user.last_active_at.replace(tzinfo=timezone.utc)).total_seconds() > 60:
        user.last_active_at = now
        db.commit()
    return user


def _admin_secret() -> str:
    return settings.ADMIN_SECRET_KEY or f"{settings.SECRET_KEY}:vertex-admin-scope"


def create_admin_token(admin: AdminUser) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=settings.ADMIN_TOKEN_EXPIRE_MINUTES)
    return jwt.encode(
        {
            "sub": str(admin.id),
            "role": admin.role,
            "scope": "admin",
            "exp": exp,
        },
        _admin_secret(),
        algorithm="HS256",
    )


def get_current_admin(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> AdminUser:
    err = HTTPException(401, "Admin session expired or unauthorized.")
    if not creds:
        raise err
    try:
        payload = jwt.decode(creds.credentials, _admin_secret(), algorithms=["HS256"])
        if payload.get("scope") != "admin":
            raise err
        aid = uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise err
    admin = db.get(AdminUser, aid)
    if not admin:
        raise err
    if not admin.is_active:
        raise HTTPException(401, "Administrator account has been disabled.")
    if admin.role not in ADMIN_ROLES:
        raise HTTPException(403, "Administrator access required.")
    return admin


def admin_permissions(role: str) -> set[str]:
    return ADMIN_PERMISSIONS.get(role, set())


def require_permissions(*permissions: str):
    def _dep(admin: AdminUser = Depends(get_current_admin)) -> AdminUser:
        granted = admin_permissions(admin.role)
        if "*" not in granted and not set(permissions).issubset(granted):
            raise HTTPException(403, "Insufficient administrator permissions.")
        return admin

    return _dep


def require_primary_admin(
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminUser:
    email = settings.INITIAL_ADMIN_EMAIL.strip().lower()
    if not email:
        raise HTTPException(503, "Primary administrator is not configured.")

    primary = db.scalar(select(AdminUser).where(func.lower(AdminUser.email) == email))
    if not primary or not primary.is_active or primary.role != "super_admin":
        raise HTTPException(503, "Primary administrator is not configured correctly.")
    if primary.id != admin.id:
        raise HTTPException(403, "Only the primary administrator can manage administrators.")
    return primary


def require_roles(*roles: str):
    def _dep(admin: AdminUser = Depends(get_current_admin)) -> AdminUser:
        if admin.role not in roles:
            raise HTTPException(403, "Insufficient administrator permissions.")
        return admin
    return _dep
