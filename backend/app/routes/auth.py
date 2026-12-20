import math
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import ActivityLog, LoginHistory, User
from ..schemas import LoginIn, RegisterIn, TokenOut, UserOut
from ..security import create_token, get_current_user, hash_password, verify_password
from ..services.admin_notifications import notify_admins

MAX_ATTEMPTS, LOCK_MINUTES = 5, 15
router = APIRouter(prefix="/api/auth", tags=["auth"])


def _client_info(request: Request) -> tuple[str | None, str | None]:
    ip = request.client.host if request.client else None
    ua = (request.headers.get("user-agent") or "")[:255] or None
    return ip, ua


@router.post("/register", response_model=TokenOut, status_code=201)
def register(data: RegisterIn, request: Request, db: Session = Depends(get_db)):
    if db.scalar(select(User).where(User.email == data.email)):
        raise HTTPException(409, "An account with this email already exists")
    now = datetime.now(timezone.utc)
    user = User(
        full_name=data.full_name,
        email=data.email,
        password_hash=hash_password(data.password),
        status="active",
        last_login_at=now,
        last_active_at=now,
        login_count=1,
    )
    db.add(user)
    try:
        db.flush()
        ip, ua = _client_info(request)
        db.add(LoginHistory(user_id=user.id, ip_address=ip, user_agent=ua, success=True))
        activity = ActivityLog(
            user_id=user.id,
            event_type="user_registered",
            description=f"New user registered: {user.full_name} ({user.email})",
            severity="info",
        )
        db.add(activity)
        db.flush()
        notify_admins(
            db,
            title="New user registration",
            message=f"{user.full_name} ({user.email}) registered.",
            category="user",
            severity="info",
            source_event=f"activity:{activity.id}",
            recipient_roles={"admin", "super_admin"},
            related_entity_id=str(user.id),
            href=f"/admin/users/{user.id}",
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    return TokenOut(access_token=create_token(user.id), user=user)


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, request: Request, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email))
    now = datetime.now(timezone.utc)
    ip, ua = _client_info(request)

    if user and user.locked_until:
        locked_until = user.locked_until if user.locked_until.tzinfo else user.locked_until.replace(tzinfo=timezone.utc)
        if locked_until > now:
            mins = math.ceil((locked_until - now).total_seconds() / 60)
            raise HTTPException(429, f"Too many failed attempts. Try again in {mins} minute(s).")

    if not user or not verify_password(data.password, user.password_hash):
        if user:
            user.failed_attempts += 1
            if user.failed_attempts >= MAX_ATTEMPTS:
                user.locked_until = now + timedelta(minutes=LOCK_MINUTES)
                user.failed_attempts = 0
                activity = ActivityLog(
                    user_id=user.id,
                    event_type="account_locked",
                    description=f"User locked out after {MAX_ATTEMPTS} failed login attempts: {user.email}",
                    severity="warning",
                )
                db.add(activity)
                db.flush()
                notify_admins(
                    db,
                    title="Repeated failed login attempts",
                    message=f"{user.email} was locked out after repeated failed login attempts.",
                    category="user",
                    severity="warning",
                    source_event=f"activity:{activity.id}",
                    recipient_roles={"admin", "super_admin"},
                    related_entity_id=str(user.id),
                    href=f"/admin/users/{user.id}",
                )
            db.add(LoginHistory(user_id=user.id, ip_address=ip, user_agent=ua, success=False))
            db.commit()
        raise HTTPException(401, "Invalid email or password")

    if getattr(user, "status", "active") == "suspended":
        raise HTTPException(403, "Your account has been suspended. Please contact support.")

    user.failed_attempts, user.locked_until = 0, None
    user.last_login_at = now
    user.last_active_at = now
    user.login_count = (user.login_count or 0) + 1
    db.add(LoginHistory(user_id=user.id, ip_address=ip, user_agent=ua, success=True))
    db.add(
        ActivityLog(
            user_id=user.id,
            event_type="user_login",
            description=f"User logged in: {user.email}",
            severity="info",
        )
    )
    db.commit()
    return TokenOut(access_token=create_token(user.id), user=user)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user
