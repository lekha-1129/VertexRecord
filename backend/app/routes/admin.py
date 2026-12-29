import csv
import hashlib
import io
import logging
import math
import os
import secrets
import shutil
import time
import uuid
from datetime import date, datetime, time as datetime_time, timedelta, timezone
from urllib.parse import quote
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, field_validator
from sqlalchemy import and_, case, cast, func, literal, or_, select, String, text, union_all, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, aliased
from ..config import settings
from ..database import get_db
from ..models import (
    ActivityLog,
    AdminAuditLog,
    AdminInvitation,
    AdminNotification,
    AdminUser,
    ApiErrorLog,
    LoginHistory,
    Payment,
    Recording,
    Subscription,
    SubscriptionPlan,
    UpscaleJob,
    User,
)
from ..security import (
    admin_permissions,
    create_admin_token,
    get_current_admin,
    require_permissions,
    require_primary_admin,
    verify_password,
    hash_password,
)
from ..schemas import check_password
from ..services.admin_analytics import (
    get_overview_metrics,
    get_recording_analytics,
    get_resolution_analytics,
    get_revenue_analytics,
    get_user_analytics,
    resolve_date_window,
)
from ..services.supabase_sync import set_supabase_user_ban, sync_from_supabase
from ..services.admin_notifications import notify_admins
from ..services.admin_email import (
    EmailDeliveryError,
    email_delivery_configured,
    send_administrator_invitation,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


class AdminLoginIn(BaseModel):
    email: EmailStr
    password: str

    @field_validator("email")
    @classmethod
    def v_email(cls, v: str) -> str:
        return v.lower().strip()


class UserStatusPatchIn(BaseModel):
    status: str
    reason: str | None = None

    @field_validator("status")
    @classmethod
    def v_status(cls, v: str) -> str:
        val = v.lower().strip()
        if val not in {"active", "suspended"}:
            raise ValueError("Status must be 'active' or 'suspended'")
        return val


class AdminInvitationIn(BaseModel):
    full_name: str
    email: EmailStr
    role: str

    @field_validator("full_name")
    @classmethod
    def v_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if not 2 <= len(value) <= 80:
            raise ValueError("Name must be between 2 and 80 characters")
        return value

    @field_validator("email")
    @classmethod
    def v_email(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("role")
    @classmethod
    def v_role(cls, value: str) -> str:
        role = value.strip().lower()
        if role not in {"admin", "analyst"}:
            raise ValueError("Invited administrators must have the admin or analyst role")
        return role


class AdminActivationIn(BaseModel):
    token: str
    password: str

    @field_validator("password")
    @classmethod
    def v_password(cls, value: str) -> str:
        return check_password(value)


class AdminUpdateIn(BaseModel):
    role: str | None = None
    is_active: bool | None = None

    @field_validator("role")
    @classmethod
    def v_role(cls, value: str | None) -> str | None:
        if value is None:
            return None
        role = value.strip().lower()
        if role not in {"admin", "analyst"}:
            raise ValueError("Administrator role must be admin or analyst")
        return role


def _admin_out(admin: AdminUser) -> dict:
    primary_email = settings.INITIAL_ADMIN_EMAIL.strip().lower()
    return {
        "id": str(admin.id),
        "full_name": admin.full_name,
        "email": admin.email,
        "role": admin.role,
        "is_active": admin.is_active,
        "is_primary": admin.email.lower() == primary_email and admin.role == "super_admin",
        "permissions": sorted(admin_permissions(admin.role)),
        "last_login_at": admin.last_login_at.isoformat() if admin.last_login_at else None,
    }


def _csv_response(filename: str, headers: list[str], rows: list[list]) -> StreamingResponse:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    writer.writerows(rows)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _date_filters(column, start_date: date | None, end_date: date | None):
    if start_date and end_date and start_date > end_date:
        raise HTTPException(422, "Start date must be on or before end date")

    filters = []
    if start_date:
        filters.append(datetime.combine(start_date, datetime_time.min, tzinfo=timezone.utc) <= column)
    if end_date:
        end_exclusive = datetime.combine(end_date + timedelta(days=1), datetime_time.min, tzinfo=timezone.utc)
        filters.append(column < end_exclusive)
    return filters


def _activity_events_query():
    target_user = aliased(User)
    target_admin = aliased(AdminUser)

    user_events = (
        select(
            cast(ActivityLog.id, String).label("id"),
            case(
                (ActivityLog.event_type == "account_locked", literal("system")),
                else_=literal("user"),
            ).label("source"),
            ActivityLog.event_type.label("event_type"),
            ActivityLog.description.label("description"),
            ActivityLog.severity.label("severity"),
            cast(ActivityLog.user_id, String).label("user_id"),
            User.full_name.label("user_name"),
            User.email.label("user_email"),
            literal(None, String).label("actor_name"),
            literal(None, String).label("actor_email"),
            case(
                (ActivityLog.user_id.is_not(None), literal("user")),
                else_=literal("system"),
            ).label("target_type"),
            cast(ActivityLog.user_id, String).label("target_id"),
            ActivityLog.created_at.label("created_at"),
        )
        .select_from(ActivityLog)
        .outerjoin(User, ActivityLog.user_id == User.id)
        .where(ActivityLog.event_type.notin_(("user_suspended", "user_reactivated")))
    )

    failed_logins = (
        select(
            cast(LoginHistory.id, String).label("id"),
            literal("user").label("source"),
            literal("login_failed").label("event_type"),
            literal("Failed sign-in attempt").label("description"),
            literal(None, String).label("severity"),
            cast(LoginHistory.user_id, String).label("user_id"),
            User.full_name.label("user_name"),
            User.email.label("user_email"),
            literal(None, String).label("actor_name"),
            literal(None, String).label("actor_email"),
            literal("user").label("target_type"),
            cast(LoginHistory.user_id, String).label("target_id"),
            LoginHistory.created_at.label("created_at"),
        )
        .select_from(LoginHistory)
        .join(User, LoginHistory.user_id == User.id)
        .where(LoginHistory.success.is_(False))
    )

    admin_events = (
        select(
            cast(AdminAuditLog.id, String).label("id"),
            literal("administrator").label("source"),
            AdminAuditLog.action.label("event_type"),
            func.coalesce(AdminAuditLog.details, AdminAuditLog.action).label("description"),
            literal(None, String).label("severity"),
            case(
                (AdminAuditLog.target_type == "user", AdminAuditLog.target_id),
                else_=literal(None, String),
            ).label("user_id"),
            func.coalesce(target_user.full_name, target_admin.full_name).label("user_name"),
            func.coalesce(target_user.email, target_admin.email).label("user_email"),
            AdminUser.full_name.label("actor_name"),
            AdminUser.email.label("actor_email"),
            AdminAuditLog.target_type.label("target_type"),
            AdminAuditLog.target_id.label("target_id"),
            AdminAuditLog.created_at.label("created_at"),
        )
        .select_from(AdminAuditLog)
        .outerjoin(AdminUser, AdminAuditLog.admin_id == AdminUser.id)
        .outerjoin(
            target_user,
            and_(
                AdminAuditLog.target_type == "user",
                func.replace(AdminAuditLog.target_id, "-", "")
                == func.replace(cast(target_user.id, String), "-", ""),
            ),
        )
        .outerjoin(
            target_admin,
            and_(
                AdminAuditLog.target_type == "admin_user",
                func.replace(AdminAuditLog.target_id, "-", "")
                == func.replace(cast(target_admin.id, String), "-", ""),
            ),
        )
    )

    return union_all(user_events, failed_logins, admin_events).subquery()


def _query_activity(
    db: Session,
    *,
    event_type: str | None,
    severity: str | None,
    source: str | None,
    user_id,
    search: str | None,
    start_date: date | None,
    end_date: date | None,
    page: int,
    page_size: int,
):
    events = _activity_events_query()
    stmt = select(events)
    if event_type:
        stmt = stmt.where(events.c.event_type == event_type)
    if severity:
        stmt = stmt.where(events.c.severity == severity)
    if source:
        if source not in {"user", "system", "administrator"}:
            raise HTTPException(422, "Source must be 'user', 'system', or 'administrator'")
        stmt = stmt.where(events.c.source == source)
    if user_id:
        stmt = stmt.where(func.replace(events.c.user_id, "-", "") == user_id.hex)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                events.c.event_type.ilike(pattern),
                events.c.description.ilike(pattern),
                events.c.user_name.ilike(pattern),
                events.c.user_email.ilike(pattern),
                events.c.actor_name.ilike(pattern),
                events.c.actor_email.ilike(pattern),
            )
        )
    stmt = stmt.where(*_date_filters(events.c.created_at, start_date, end_date))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(events.c.created_at.desc(), events.c.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).mappings().all()
    return {
        "items": [dict(row) for row in rows],
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


# ---------------------------------------------------------------------------
# Admin Authentication (strictly separate from normal user auth)
# ---------------------------------------------------------------------------

@router.post("/auth/login")
def admin_login(data: AdminLoginIn, db: Session = Depends(get_db)):
    admin = db.scalar(select(AdminUser).where(AdminUser.email == data.email))
    if not admin or not verify_password(data.password, admin.password_hash):
        raise HTTPException(401, "Invalid administrator credentials")
    if not admin.is_active:
        raise HTTPException(403, "Administrator account is disabled")

    admin.last_login_at = datetime.now(timezone.utc)
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            action="admin_login",
            target_type="admin_user",
            target_id=str(admin.id),
            details=f"Admin {admin.email} signed in",
        )
    )
    db.commit()
    return {
        "access_token": create_admin_token(admin),
        "token_type": "bearer",
        "admin": _admin_out(admin),
    }


@router.get("/auth/me")
def admin_me(admin: AdminUser = Depends(get_current_admin)):
    return _admin_out(admin)


@router.post("/auth/logout")
def admin_logout(admin: AdminUser = Depends(get_current_admin), db: Session = Depends(get_db)):
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            action="admin_logout",
            target_type="admin_user",
            target_id=str(admin.id),
            details=f"Admin {admin.email} signed out",
        )
    )
    db.commit()
    return {"ok": True}


@router.get("/administrators")
def list_administrators(
    _primary: AdminUser = Depends(require_primary_admin),
    db: Session = Depends(get_db),
):
    admins = db.scalars(select(AdminUser).order_by(AdminUser.created_at.asc())).all()
    now = datetime.now(timezone.utc)
    invitations = db.scalars(
        select(AdminInvitation)
        .order_by(AdminInvitation.created_at.desc())
    ).all()

    def invitation_status(invitation: AdminInvitation) -> str:
        if invitation.accepted_at:
            return "accepted"
        if invitation.revoked_at:
            return "revoked"
        expires_at = invitation.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        return "expired" if expires_at <= now else "pending"

    return {
        "administrators": [_admin_out(item) for item in admins],
        "email_delivery_configured": email_delivery_configured(),
        "invitations": [
            {
                "id": str(item.id),
                "full_name": item.full_name,
                "email": item.email,
                "role": item.role,
                "status": invitation_status(item),
                "email_delivery_status": item.email_delivery_status,
                "email_delivery_error": item.email_delivery_error,
                "email_sent_at": item.email_sent_at.isoformat() if item.email_sent_at else None,
                "expires_at": item.expires_at.isoformat(),
                "created_at": item.created_at.isoformat(),
            }
            for item in invitations
        ],
    }


def _send_invitation_email(
    db: Session,
    invitation: AdminInvitation,
    raw_token: str,
) -> dict[str, str | bool | None]:
    activation_url = (
        f"{settings.FRONTEND_BASE_URL.rstrip('/')}/admin/activate#token={quote(raw_token, safe='')}"
    )
    if not email_delivery_configured():
        invitation.email_delivery_status = "not_configured"
        invitation.email_delivery_error = "SMTP is not configured; no invitation email was sent."
    else:
        try:
            send_administrator_invitation(invitation.email, invitation.full_name, activation_url)
        except EmailDeliveryError as exc:
            invitation.email_delivery_status = "failed"
            invitation.email_delivery_error = str(exc)
        else:
            invitation.email_delivery_status = "sent"
            invitation.email_delivery_error = None
            invitation.email_sent_at = datetime.now(timezone.utc)
    db.add(invitation)
    db.commit()
    return {
        "activation_url": activation_url,
        "email_sent": invitation.email_delivery_status == "sent",
        "email_delivery_status": invitation.email_delivery_status,
        "email_delivery_error": invitation.email_delivery_error,
    }


@router.post("/administrators/invitations", status_code=201)
def create_administrator_invitation(
    payload: AdminInvitationIn,
    admin: AdminUser = Depends(require_primary_admin),
    db: Session = Depends(get_db),
):
    if db.scalar(select(AdminUser.id).where(func.lower(AdminUser.email) == payload.email)):
        raise HTTPException(409, "An administrator with this email already exists.")

    existing_invitation = db.scalar(
        select(AdminInvitation.id).where(
            func.lower(AdminInvitation.email) == payload.email,
            AdminInvitation.accepted_at.is_(None),
            AdminInvitation.revoked_at.is_(None),
        )
    )
    if existing_invitation:
        raise HTTPException(409, "An active invitation already exists for this email. Resend it instead.")

    now = datetime.now(timezone.utc)
    raw_token = secrets.token_urlsafe(32)
    invitation = AdminInvitation(
        full_name=payload.full_name,
        email=payload.email,
        role=payload.role,
        token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
        invited_by=admin.id,
        expires_at=now + timedelta(hours=48),
        email_delivery_status="pending",
    )
    db.add(invitation)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            409,
            "An active invitation already exists for this email. Resend it instead.",
        ) from exc
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            action="admin_invitation_created",
            target_type="admin_invitation",
            target_id=str(invitation.id),
            details=f"Invited {payload.email} as {payload.role}; activation expires in 48 hours",
        )
    )
    notify_admins(
        db,
        title="Administrator invited",
        message=f"{payload.email} was invited as {payload.role}.",
        category="administrator",
        severity="info",
        source_event=f"admin-invitation:{invitation.id}",
        recipient_roles={"admin", "super_admin"},
        related_entity_id=str(invitation.id),
        href="/admin/settings",
    )
    db.commit()
    delivery = _send_invitation_email(db, invitation, raw_token)
    return {
        "id": str(invitation.id),
        "email": invitation.email,
        "role": invitation.role,
        "expires_at": invitation.expires_at.isoformat(),
        **delivery,
    }


@router.post("/administrators/invitations/{invitation_id}/resend")
def resend_administrator_invitation(
    invitation_id: uuid.UUID,
    admin: AdminUser = Depends(require_primary_admin),
    db: Session = Depends(get_db),
):
    invitation = db.get(AdminInvitation, invitation_id)
    if not invitation:
        raise HTTPException(404, "Invitation not found.")
    if invitation.accepted_at or invitation.revoked_at:
        raise HTTPException(409, "Only pending or expired invitations can be resent.")

    now = datetime.now(timezone.utc)
    raw_token = secrets.token_urlsafe(32)
    invitation.token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    invitation.expires_at = now + timedelta(hours=48)
    invitation.email_delivery_status = "pending"
    invitation.email_delivery_error = None
    invitation.email_sent_at = None
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            action="admin_invitation_resent",
            target_type="admin_invitation",
            target_id=str(invitation.id),
            details=f"Resent administrator invitation to {invitation.email}; previous activation link invalidated",
        )
    )
    notify_admins(
        db,
        title="Administrator invitation resent",
        message=f"The invitation for {invitation.email} was reissued.",
        category="administrator",
        severity="info",
        source_event=f"admin-invitation-resent:{invitation.id}:{now.isoformat()}",
        recipient_roles={"admin", "super_admin"},
        related_entity_id=str(invitation.id),
        href="/admin/settings",
    )
    db.commit()
    delivery = _send_invitation_email(db, invitation, raw_token)
    return {
        "id": str(invitation.id),
        "email": invitation.email,
        "role": invitation.role,
        "expires_at": invitation.expires_at.isoformat(),
        **delivery,
    }


@router.delete("/administrators/invitations/{invitation_id}")
def revoke_administrator_invitation(
    invitation_id: uuid.UUID,
    admin: AdminUser = Depends(require_primary_admin),
    db: Session = Depends(get_db),
):
    invitation = db.get(AdminInvitation, invitation_id)
    if not invitation:
        raise HTTPException(404, "Invitation not found.")
    if invitation.accepted_at or invitation.revoked_at:
        raise HTTPException(409, "Invitation is no longer active.")

    invitation.revoked_at = datetime.now(timezone.utc)
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            action="admin_invitation_revoked",
            target_type="admin_invitation",
            target_id=str(invitation.id),
            details=f"Revoked invitation for {invitation.email}",
        )
    )
    db.commit()
    return {"id": str(invitation.id), "revoked": True}


@router.post("/administrators/activate")
def activate_administrator(payload: AdminActivationIn, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    invitation = db.scalar(
        select(AdminInvitation)
        .where(AdminInvitation.token_hash == token_hash)
        .with_for_update()
    )
    if not invitation:
        raise HTTPException(400, "Activation link is invalid or expired.")

    now = datetime.now(timezone.utc)
    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if invitation.accepted_at or invitation.revoked_at or expires_at <= now:
        raise HTTPException(400, "Activation link is invalid or expired.")
    if db.scalar(select(AdminUser.id).where(func.lower(AdminUser.email) == invitation.email.lower())):
        raise HTTPException(409, "An administrator with this email already exists.")

    new_admin = AdminUser(
        full_name=invitation.full_name,
        email=invitation.email,
        password_hash=hash_password(payload.password),
        role=invitation.role,
        is_active=True,
    )
    db.add(new_admin)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An administrator with this email already exists.")
    invitation.accepted_at = now
    db.add(
        AdminAuditLog(
            admin_id=new_admin.id,
            action="admin_invitation_accepted",
            target_type="admin_user",
            target_id=str(new_admin.id),
            details=f"Activated administrator account for {new_admin.email} as {new_admin.role}",
        )
    )
    notify_admins(
        db,
        title="Administrator account created",
        message=f"{new_admin.full_name} ({new_admin.email}) activated an administrator account as {new_admin.role}.",
        category="administrator",
        severity="info",
        source_event=f"admin-created:{new_admin.id}",
        recipient_roles={"admin", "super_admin"},
        related_entity_id=str(new_admin.id),
        href="/admin/settings",
    )
    db.commit()
    return {"ok": True, "message": "Administrator account activated. Sign in to continue."}


@router.patch("/administrators/{admin_id}")
def update_administrator(
    admin_id: uuid.UUID,
    payload: AdminUpdateIn,
    admin: AdminUser = Depends(require_primary_admin),
    db: Session = Depends(get_db),
):
    target = db.get(AdminUser, admin_id)
    if not target:
        raise HTTPException(404, "Administrator not found.")

    configured_primary = settings.INITIAL_ADMIN_EMAIL.strip().lower()
    if target.email.lower() == configured_primary:
        raise HTTPException(409, "The configured primary administrator is immutable.")
    if target.id == admin.id:
        raise HTTPException(409, "You cannot change your own administrator access.")
    if payload.role is None and payload.is_active is None:
        raise HTTPException(422, "Provide a role or active-status change.")

    old_role = target.role
    old_active = target.is_active
    if payload.role is not None:
        target.role = payload.role
    if payload.is_active is not None:
        target.is_active = payload.is_active

    active_super_admins = db.scalar(
        select(func.count(AdminUser.id)).where(
            AdminUser.role == "super_admin", AdminUser.is_active.is_(True)
        )
    ) or 0
    if active_super_admins < 1:
        target.role = old_role
        target.is_active = old_active
        raise HTTPException(409, "At least one active Super Admin must remain.")

    if old_role != target.role:
        audit = AdminAuditLog(
            admin_id=admin.id,
            action="admin_role_changed",
            target_type="admin_user",
            target_id=str(target.id),
            details=f"Changed role from {old_role} to {target.role}",
        )
        db.add(audit)
        db.flush()
        notify_admins(
            db,
            title="Administrator role changed",
            message=f"{target.email} changed from {old_role} to {target.role}.",
            category="administrator",
            severity="warning",
            source_event=f"audit:{audit.id}",
            recipient_roles={"admin", "super_admin"},
            related_entity_id=str(target.id),
            href="/admin/settings",
        )
    if old_active != target.is_active:
        action = "admin_activated" if target.is_active else "admin_deactivated"
        audit = AdminAuditLog(
            admin_id=admin.id,
            action=action,
            target_type="admin_user",
            target_id=str(target.id),
            details=f"Changed active status from {old_active} to {target.is_active}",
        )
        db.add(audit)
        db.flush()
        notify_admins(
            db,
            title="Administrator account status changed",
            message=f"{target.email} was {'activated' if target.is_active else 'deactivated'}.",
            category="administrator",
            severity="warning" if not target.is_active else "info",
            source_event=f"audit:{audit.id}",
            recipient_roles={"admin", "super_admin"},
            related_entity_id=str(target.id),
            href="/admin/settings",
        )
    db.commit()
    return _admin_out(target)


@router.get("/admin-activity")
def list_admin_activity(
    action: str | None = Query(None, max_length=80),
    search: str | None = Query(None, max_length=255),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    _admin: AdminUser = Depends(require_permissions("admin_activity:read")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(AdminAuditLog, AdminUser)
        .outerjoin(AdminUser, AdminAuditLog.admin_id == AdminUser.id)
    )
    if action:
        stmt = stmt.where(AdminAuditLog.action == action)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                AdminAuditLog.action.ilike(pattern),
                AdminAuditLog.details.ilike(pattern),
                AdminUser.full_name.ilike(pattern),
                AdminUser.email.ilike(pattern),
            )
        )
    stmt = stmt.where(*_date_filters(AdminAuditLog.created_at, start_date, end_date))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(AdminAuditLog.created_at.desc(), AdminAuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [
            {
                "id": str(entry.id),
                "action": entry.action,
                "target_type": entry.target_type,
                "target_id": entry.target_id,
                "details": entry.details,
                "actor_name": actor.full_name if actor else "Former administrator",
                "actor_email": actor.email if actor else None,
                "created_at": entry.created_at.isoformat() if entry.created_at else None,
            }
            for entry, actor in rows
        ],
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


# ---------------------------------------------------------------------------
# Overview & Analytics
# ---------------------------------------------------------------------------

@router.get("/dashboard/overview")
def dashboard_overview(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(require_permissions("analytics:read")),
    db: Session = Depends(get_db),
):
    sync_from_supabase(db)
    return get_overview_metrics(db, range, start_date, end_date)


@router.get("/analytics/users")
def analytics_users(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(require_permissions("analytics:read")),
    db: Session = Depends(get_db),
):
    return get_user_analytics(db, range, start_date, end_date)


@router.get("/analytics/recordings")
def analytics_recordings(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    admin: AdminUser = Depends(require_permissions("recordings:analytics")),
    db: Session = Depends(get_db),
):
    data = get_recording_analytics(db, range, start_date, end_date)
    if admin.role == "analyst":
        data.pop("top_users", None)
    return data


@router.get("/recordings")
def list_admin_recordings(
    search: str | None = Query(None, max_length=255),
    resolution: str | None = Query(None),
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    sort_by: str = Query("created_at"),
    sort_dir: str = Query("desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _admin: AdminUser = Depends(require_permissions("recordings:read")),
    db: Session = Depends(get_db),
):
    sync_from_supabase(db)
    start_dt, end_dt, _, _, _ = resolve_date_window(range, start_date, end_date)
    stmt = select(Recording, User).join(User, Recording.user_id == User.id)
    conditions = [Recording.created_at <= end_dt]
    if start_dt:
        conditions.append(Recording.created_at >= start_dt)
    if search:
        pattern = f"%{search.strip()}%"
        conditions.append(
            or_(Recording.title.ilike(pattern), User.full_name.ilike(pattern), User.email.ilike(pattern))
        )
    resolution_filters = {
        "720p": and_(Recording.width == 1280, Recording.height == 720),
        "1080p": and_(Recording.width == 1920, Recording.height == 1080),
        "1440p": and_(Recording.width == 2560, Recording.height == 1440),
        "4k": and_(Recording.width == 3840, Recording.height == 2160),
        "other": ~(
            and_(Recording.width == 1280, Recording.height == 720)
            | and_(Recording.width == 1920, Recording.height == 1080)
            | and_(Recording.width == 2560, Recording.height == 1440)
            | and_(Recording.width == 3840, Recording.height == 2160)
        ),
    }
    if resolution:
        resolution_key = resolution.lower()
        if resolution_key not in resolution_filters:
            raise HTTPException(422, "Unsupported resolution filter.")
        conditions.append(resolution_filters[resolution_key])
    stmt = stmt.where(*conditions)

    totals = db.execute(
        select(
            func.count(Recording.id),
            func.coalesce(func.sum(Recording.duration_seconds), 0),
            func.coalesce(func.sum(Recording.size_bytes), 0),
        )
        .select_from(Recording)
        .join(User, Recording.user_id == User.id)
        .where(*conditions)
    ).one()
    sort_columns = {
        "created_at": Recording.created_at,
        "title": Recording.title,
        "duration": Recording.duration_seconds,
        "storage": Recording.size_bytes,
    }
    sort_column = sort_columns.get(sort_by, Recording.created_at)
    order_column = sort_column.asc() if sort_dir.lower() == "asc" else sort_column.desc()
    total = int(totals[0] or 0)
    rows = db.execute(
        stmt.order_by(order_column, Recording.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [
            {
                "id": str(recording.id),
                "title": recording.title,
                "user_id": str(user.id),
                "user_name": user.full_name,
                "user_email": user.email,
                "quality": recording.quality,
                "width": recording.width,
                "height": recording.height,
                "format": recording.format,
                "duration_seconds": recording.duration_seconds,
                "size_bytes": recording.size_bytes,
                "created_at": recording.created_at.isoformat() if recording.created_at else None,
                "resolution": (
                    "720p" if (recording.width, recording.height) == (1280, 720)
                    else "1080p" if (recording.width, recording.height) == (1920, 1080)
                    else "1440p" if (recording.width, recording.height) == (2560, 1440)
                    else "4K" if (recording.width, recording.height) == (3840, 2160)
                    else "Other / Custom"
                ),
            }
            for recording, user in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
        "summary": {
            "recordings": total,
            "duration_seconds": int(totals[1] or 0),
            "storage_bytes": int(totals[2] or 0),
        },
    }


@router.get("/analytics/resolutions")
def analytics_resolutions(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(require_permissions("resolutions:read")),
    db: Session = Depends(get_db),
):
    return get_resolution_analytics(db, range, start_date, end_date)


@router.get("/analytics/revenue")
def analytics_revenue(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(require_permissions("revenue:read")),
    db: Session = Depends(get_db),
):
    return get_revenue_analytics(db, range, start_date, end_date)


# ---------------------------------------------------------------------------
# User Management
# ---------------------------------------------------------------------------

@router.get("/users")
def list_users(
    search: str | None = Query(None),
    membership: str | None = Query(None),  # free | premium
    status: str | None = Query(None),      # active | suspended
    activity_status: str | None = Query(None),  # inactive | recently_active
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    sort_by: str = Query("created_at"),
    sort_dir: str = Query("desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _admin: AdminUser = Depends(require_permissions("users:read")),
    db: Session = Depends(get_db),
):
    sync_from_supabase(db)
    active_sub_users = select(Subscription.user_id).where(Subscription.status == "active")

    rec_stats = (
        select(
            Recording.user_id.label("uid"),
            func.count(Recording.id).label("total_recordings"),
            func.coalesce(func.sum(Recording.duration_seconds), 0).label("total_duration"),
            func.coalesce(func.sum(Recording.size_bytes), 0).label("total_storage"),
        )
        .group_by(Recording.user_id)
        .subquery()
    )

    stmt = select(
        User,
        func.coalesce(rec_stats.c.total_recordings, 0),
        func.coalesce(rec_stats.c.total_duration, 0),
        func.coalesce(rec_stats.c.total_storage, 0),
    ).outerjoin(rec_stats, User.id == rec_stats.c.uid)

    if search:
        pattern = f"%{search.strip()}%"
        id_pattern = f"%{search.strip().replace('-', '')}%"
        stmt = stmt.where(
            or_(
                User.full_name.ilike(pattern),
                User.email.ilike(pattern),
                cast(User.id, String).ilike(pattern),
                func.replace(cast(User.id, String), "-", "").ilike(id_pattern),
            )
        )
    if status in {"active", "suspended"}:
        stmt = stmt.where(User.status == status)
    now = datetime.now(timezone.utc)
    active_cutoff = now - timedelta(minutes=settings.ACTIVE_USER_WINDOW_MINUTES)
    inactive_cutoff = now - timedelta(days=30)
    if activity_status == "inactive":
        stmt = stmt.where(
            User.status == "active",
            or_(User.last_active_at.is_(None), User.last_active_at < inactive_cutoff),
        )
    elif activity_status == "recently_active":
        stmt = stmt.where(User.status == "active", User.last_active_at >= active_cutoff)
    elif activity_status:
        raise HTTPException(422, "Activity status must be 'inactive' or 'recently_active'.")
    if membership == "premium":
        stmt = stmt.where(User.id.in_(active_sub_users))
    elif membership == "free":
        stmt = stmt.where(User.id.not_in(active_sub_users))

    stmt = stmt.where(*_date_filters(User.created_at, start_date, end_date))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0

    sort_col = User.last_login_at if sort_by == "last_login_at" else User.created_at
    stmt = stmt.order_by(sort_col.asc() if sort_dir.lower() == "asc" else sort_col.desc())
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)

    rows = db.execute(stmt).all()
    user_ids = [r[0].id for r in rows]
    account_status_rows = db.execute(
        select(User.status, func.count(User.id)).group_by(User.status)
    ).all()
    account_statuses = {status_name: int(count) for status_name, count in account_status_rows}
    status_summary = {
        "total_registered": int(db.scalar(select(func.count(User.id))) or 0),
        "active_accounts": account_statuses.get("active", 0),
        "suspended_accounts": account_statuses.get("suspended", 0),
        "recently_active": int(
            db.scalar(
                select(func.count(User.id)).where(
                    User.status == "active",
                    User.last_active_at >= active_cutoff,
                )
            ) or 0
        ),
        "inactive_users": int(
            db.scalar(
                select(func.count(User.id)).where(
                    User.status == "active",
                    or_(User.last_active_at.is_(None), User.last_active_at < inactive_cutoff),
                )
            ) or 0
        ),
        "active_window_minutes": settings.ACTIVE_USER_WINDOW_MINUTES,
        "inactive_after_days": 30,
    }

    # Fetch preferred resolution & membership plan per page of users
    pref_res_map: dict[uuid.UUID, str] = {}
    if user_ids:
        res_rows = db.execute(
            select(Recording.user_id, Recording.quality, func.count(Recording.id).label("cnt"))
            .where(Recording.user_id.in_(user_ids))
            .group_by(Recording.user_id, Recording.quality)
            .order_by(func.count(Recording.id).desc())
        ).all()
        for uid, q, _ in res_rows:
            if uid not in pref_res_map:
                pref_res_map[uid] = q

    prem_set = set()
    if user_ids:
        prem_set = set(
            db.scalars(
                select(Subscription.user_id).where(
                    Subscription.user_id.in_(user_ids),
                    Subscription.status == "active",
                )
            ).all()
        )

    items = []
    for u, rec_cnt, rec_dur, rec_bytes in rows:
        items.append(
            {
                "id": str(u.id),
                "full_name": u.full_name,
                "email": u.email,
                "created_at": u.created_at.isoformat() if u.created_at else None,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
                "last_active_at": u.last_active_at.isoformat() if u.last_active_at else None,
                "status": getattr(u, "status", "active"),
                "membership": "Premium" if u.id in prem_set else "Free",
                "total_recordings": int(rec_cnt),
                "total_duration_seconds": int(rec_dur),
                "preferred_resolution": pref_res_map.get(u.id),
                "storage_bytes": int(rec_bytes),
            }
        )

    return {
        "items": items,
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
        "status_summary": status_summary,
    }


@router.get("/users/{user_id}")
def get_user_detail(
    user_id: uuid.UUID,
    _admin: AdminUser = Depends(require_permissions("users:read")),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")

    recordings = db.scalars(
        select(Recording).where(Recording.user_id == user.id).order_by(Recording.created_at.desc()).limit(50)
    ).all()
    subs = db.execute(
        select(Subscription, SubscriptionPlan)
        .join(SubscriptionPlan, Subscription.plan_id == SubscriptionPlan.id)
        .where(Subscription.user_id == user.id)
        .order_by(Subscription.created_at.desc())
    ).all()
    logins = db.scalars(
        select(LoginHistory).where(LoginHistory.user_id == user.id).order_by(LoginHistory.created_at.desc()).limit(20)
    ).all()

    agg = db.execute(
        select(
            func.count(Recording.id),
            func.coalesce(func.sum(Recording.duration_seconds), 0),
            func.coalesce(func.sum(Recording.size_bytes), 0),
        ).where(Recording.user_id == user.id)
    ).one()

    active_sub = next((s for s, _ in subs if s.status == "active"), None)

    return {
        "user": {
            "id": str(user.id),
            "full_name": user.full_name,
            "email": user.email,
            "status": getattr(user, "status", "active"),
            "membership": "Premium" if active_sub else "Free",
            "login_count": user.login_count or 0,
            "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
            "last_active_at": user.last_active_at.isoformat() if user.last_active_at else None,
            "created_at": user.created_at.isoformat() if user.created_at else None,
        },
        "usage": {
            "total_recordings": int(agg[0] or 0),
            "total_duration_seconds": int(agg[1] or 0),
            "total_storage_bytes": int(agg[2] or 0),
        },
        "recordings": [
            {
                "id": str(r.id),
                "title": r.title,
                "quality": r.quality,
                "selected_quality": r.selected_quality or r.quality,
                "width": r.width,
                "height": r.height,
                "fps": r.fps,
                "format": r.format,
                "duration_seconds": r.duration_seconds,
                "size_bytes": r.size_bytes,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in recordings
        ],
        "subscriptions": [
            {
                "id": str(s.id),
                "plan_name": p.name,
                "plan_code": p.code,
                "billing_cycle": p.billing_cycle,
                "price_cents": p.price_cents,
                "status": s.status,
                "started_at": s.started_at.isoformat() if s.started_at else None,
                "expires_at": s.expires_at.isoformat() if s.expires_at else None,
                "cancelled_at": s.cancelled_at.isoformat() if s.cancelled_at else None,
                "auto_renew": s.auto_renew,
            }
            for s, p in subs
        ],
        "login_history": [
            {
                "id": str(lh.id),
                "ip_address": lh.ip_address,
                "user_agent": lh.user_agent,
                "success": lh.success,
                "created_at": lh.created_at.isoformat() if lh.created_at else None,
            }
            for lh in logins
        ],
    }


@router.patch("/users/{user_id}/status")
def update_user_status(
    user_id: uuid.UUID,
    payload: UserStatusPatchIn,
    admin: AdminUser = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")

    old_status = getattr(user, "status", "active")
    if old_status == payload.status:
        return {"id": str(user.id), "status": user.status}

    user.status = payload.status
    set_supabase_user_ban(user.id, payload.status == "suspended")
    action_label = "user_suspended" if payload.status == "suspended" else "user_reactivated"
    reason_suffix = f" (Reason: {payload.reason})" if payload.reason else ""

    activity = ActivityLog(
        user_id=user.id,
        event_type=action_label,
        description=f"Account {payload.status} by admin {admin.email}{reason_suffix}",
        severity="warning" if payload.status == "suspended" else "info",
    )
    db.add(activity)
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            action=action_label,
            target_type="user",
            target_id=str(user.id),
            details=f"Changed status from {old_status} to {payload.status}{reason_suffix}",
        )
    )
    db.flush()
    notify_admins(
        db,
        title="User account status changed",
        message=f"{user.full_name} ({user.email}) was {payload.status} by {admin.full_name}.",
        category="user",
        severity="warning" if payload.status == "suspended" else "info",
        source_event=f"activity:{activity.id}",
        recipient_roles={"admin", "super_admin"},
        related_entity_id=str(user.id),
        href=f"/admin/users/{user.id}",
    )
    db.commit()
    return {"id": str(user.id), "status": user.status}


# ---------------------------------------------------------------------------
# Subscriptions & Payments
# ---------------------------------------------------------------------------

@router.get("/subscriptions")
def list_subscriptions(
    status: str | None = Query(None),
    plan_code: str | None = Query(None),
    search: str | None = Query(None),
    started_from: date | None = Query(None),
    started_to: date | None = Query(None),
    expires_from: date | None = Query(None),
    expires_to: date | None = Query(None),
    sort_by: str = Query("created_at"),
    sort_dir: str = Query("desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _admin: AdminUser = Depends(require_permissions("subscriptions:read")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Subscription, User, SubscriptionPlan)
        .join(User, Subscription.user_id == User.id)
        .join(SubscriptionPlan, Subscription.plan_id == SubscriptionPlan.id)
    )
    if status:
        stmt = stmt.where(Subscription.status == status.lower())
    if plan_code:
        stmt = stmt.where(SubscriptionPlan.code == plan_code)
    if search:
        p = f"%{search.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(p), User.email.ilike(p)))
    stmt = stmt.where(*_date_filters(Subscription.started_at, started_from, started_to))
    stmt = stmt.where(*_date_filters(Subscription.expires_at, expires_from, expires_to))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    sort_columns = {
        "created_at": Subscription.created_at,
        "started_at": Subscription.started_at,
        "expires_at": Subscription.expires_at,
    }
    sort_column = sort_columns.get(sort_by, Subscription.created_at)
    sort_order = sort_column.asc() if sort_dir.lower() == "asc" else sort_column.desc()
    rows = db.execute(
        stmt.order_by(sort_order, Subscription.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    # Latest payment status per subscription
    sub_ids = [s.id for s, _, _ in rows]
    user_ids = list({u.id for _, u, _ in rows})
    pay_map: dict[uuid.UUID, str] = {}
    if sub_ids:
        pay_rows = db.execute(
            select(Payment.subscription_id, Payment.status)
            .where(Payment.subscription_id.in_(sub_ids))
            .order_by(Payment.created_at.desc())
        ).all()
        for sid, pstatus in pay_rows:
            if sid and sid not in pay_map:
                pay_map[sid] = pstatus

    usage_rows = []
    if user_ids:
        usage_rows = db.execute(
            select(
                Recording.user_id,
                func.count(Recording.id),
                func.coalesce(func.sum(Recording.duration_seconds), 0),
                func.coalesce(func.sum(Recording.size_bytes), 0),
            )
            .where(Recording.user_id.in_(user_ids))
            .group_by(Recording.user_id)
        ).all()
    usage_by_user = {
        row[0]: {
            "recordings": int(row[1]),
            "duration_seconds": int(row[2]),
            "storage_bytes": int(row[3]),
        }
        for row in usage_rows
    }

    # Plan distribution
    plan_dist_rows = db.execute(
        select(SubscriptionPlan.name, SubscriptionPlan.code, SubscriptionPlan.billing_cycle, func.count(Subscription.id))
        .select_from(Subscription)
        .join(SubscriptionPlan, Subscription.plan_id == SubscriptionPlan.id)
        .group_by(SubscriptionPlan.name, SubscriptionPlan.code, SubscriptionPlan.billing_cycle)
    ).all()

    status_rows = db.execute(
        select(Subscription.status, func.count(Subscription.id)).group_by(Subscription.status)
    ).all()
    member_summary = {
        "total_members": int(db.scalar(select(func.count(func.distinct(Subscription.user_id)))) or 0),
        "active_members": int(
            db.scalar(
                select(func.count(func.distinct(Subscription.user_id))).where(Subscription.status == "active")
            )
            or 0
        ),
        "expired_members": int(
            db.scalar(
                select(func.count(func.distinct(Subscription.user_id))).where(Subscription.status == "expired")
            )
            or 0
        ),
        "cancelled_members": int(
            db.scalar(
                select(func.count(func.distinct(Subscription.user_id))).where(Subscription.status == "cancelled")
            )
            or 0
        ),
    }

    return {
        "items": [
            {
                "id": str(s.id),
                "user_id": str(u.id),
                "user_name": u.full_name,
                "email": u.email,
                "plan_name": p.name,
                "plan_code": p.code,
                "billing_cycle": p.billing_cycle,
                "price_cents": p.price_cents,
                "started_at": s.started_at.isoformat() if s.started_at else None,
                "expires_at": s.expires_at.isoformat() if s.expires_at else None,
                "cancelled_at": s.cancelled_at.isoformat() if s.cancelled_at else None,
                "auto_renew": s.auto_renew,
                "payment_status": pay_map.get(s.id, "none"),
                "subscription_status": s.status,
                "auto_renew": s.auto_renew,
                "recording_usage": usage_by_user.get(
                    u.id, {"recordings": 0, "duration_seconds": 0, "storage_bytes": 0}
                ),
            }
            for s, u, p in rows
        ],
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
        "plan_distribution": [
            {"name": r[0], "code": r[1], "billing_cycle": r[2], "count": int(r[3])}
            for r in plan_dist_rows
        ],
        "status_summary": {r[0]: int(r[1]) for r in status_rows},
        "member_summary": member_summary,
    }


@router.get("/payments")
def list_payments(
    status: str | None = Query(None),
    range: str | None = Query(None),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    search: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _admin: AdminUser = Depends(require_permissions("payments:read")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Payment, User, SubscriptionPlan)
        .join(User, Payment.user_id == User.id)
        .outerjoin(SubscriptionPlan, Payment.plan_id == SubscriptionPlan.id)
    )
    if status:
        stmt = stmt.where(Payment.status == status.lower())
    if search:
        p = f"%{search.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(p), User.email.ilike(p), Payment.provider_ref.ilike(p)))
    s_dt, e_dt, _, _, _ = resolve_date_window(range, start_date, end_date)
    if s_dt:
        stmt = stmt.where(Payment.created_at >= s_dt)
    stmt = stmt.where(Payment.created_at <= e_dt)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(Payment.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()

    return {
        "items": [
            {
                "id": str(pay.id),
                "user_id": str(u.id),
                "user_name": u.full_name,
                "email": u.email,
                "plan_name": plan.name if plan else None,
                "subscription_id": str(pay.subscription_id) if pay.subscription_id else None,
                "amount_cents": pay.amount_cents,
                "refunded_amount_cents": pay.refunded_amount_cents,
                "currency": pay.currency,
                "status": pay.status,
                "provider": pay.provider,
                "provider_ref": pay.provider_ref,
                "paid_at": pay.paid_at.isoformat() if pay.paid_at else None,
                "created_at": pay.created_at.isoformat() if pay.created_at else None,
            }
            for pay, u, plan in rows
        ],
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


# ---------------------------------------------------------------------------
# Activity Logs & Notifications
# ---------------------------------------------------------------------------

@router.get("/activity")
def list_activity(
    event_type: str | None = Query(None),
    severity: str | None = Query(None),
    source: str | None = Query(None),
    user_id: uuid.UUID | None = Query(None),
    search: str | None = Query(None, max_length=255),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    _admin: AdminUser = Depends(require_permissions("admin_activity:read")),
    db: Session = Depends(get_db),
):
    return _query_activity(
        db,
        event_type=event_type,
        severity=severity,
        source=source,
        user_id=user_id,
        search=search,
        start_date=start_date,
        end_date=end_date,
        page=page,
        page_size=page_size,
    )


@router.get("/user-activity")
def list_user_activity(
    event_type: str | None = Query(None, max_length=50),
    severity: str | None = Query(None),
    user_id: uuid.UUID | None = Query(None),
    search: str | None = Query(None, max_length=255),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    _admin: AdminUser = Depends(require_permissions("user_activity:read")),
    db: Session = Depends(get_db),
):
    return _query_activity(
        db,
        event_type=event_type,
        severity=severity,
        source="user",
        user_id=user_id,
        search=search,
        start_date=start_date,
        end_date=end_date,
        page=page,
        page_size=page_size,
    )


@router.get("/notifications")
def list_notifications(
    page: int = Query(1, ge=1),
    page_size: int = Query(15, ge=1, le=100),
    limit: int | None = Query(None, ge=1, le=50),
    category: str | None = Query(None),
    severity: str | None = Query(None),
    unread_only: bool = Query(False),
    search: str | None = Query(None, max_length=255),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    admin: AdminUser = Depends(require_permissions("notifications:read")),
    db: Session = Depends(get_db),
):
    if category and category not in {"user", "recording", "membership", "system", "administrator"}:
        raise HTTPException(422, "Unsupported notification category.")
    if severity and severity not in {"info", "warning", "critical"}:
        raise HTTPException(422, "Unsupported notification severity.")
    if start_date and end_date and start_date > end_date:
        raise HTTPException(422, "Start date must be on or before end date.")

    if limit is not None:
        page_size = limit
    stmt = select(AdminNotification).where(AdminNotification.admin_id == admin.id)
    if category:
        stmt = stmt.where(AdminNotification.category == category)
    if severity:
        stmt = stmt.where(AdminNotification.severity == severity)
    if unread_only:
        stmt = stmt.where(AdminNotification.is_read.is_(False))
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(AdminNotification.title.ilike(pattern), AdminNotification.message.ilike(pattern))
        )
    stmt = stmt.where(*_date_filters(AdminNotification.created_at, start_date, end_date))

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    unread_count = int(
        db.scalar(
            select(func.count(AdminNotification.id)).where(
                AdminNotification.admin_id == admin.id,
                AdminNotification.is_read.is_(False),
            )
        )
        or 0
    )
    rows = db.scalars(
        stmt.order_by(AdminNotification.created_at.desc(), AdminNotification.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [
            {
                "id": str(item.id),
                "title": item.title,
                "message": item.message,
                "category": item.category,
                "severity": item.severity,
                "source_event": item.source_event,
                "related_entity_id": item.related_entity_id,
                "href": item.href,
                "is_read": item.is_read,
                "created_at": item.created_at.isoformat() if item.created_at else None,
                "read_at": item.read_at.isoformat() if item.read_at else None,
            }
            for item in rows
        ],
        "total": total,
        "unread_count": unread_count,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


@router.get("/notifications/unread-count")
def unread_notification_count(
    admin: AdminUser = Depends(require_permissions("notifications:read")),
    db: Session = Depends(get_db),
):
    count = db.scalar(
        select(func.count(AdminNotification.id)).where(
            AdminNotification.admin_id == admin.id,
            AdminNotification.is_read.is_(False),
        )
    ) or 0
    return {"unread_count": int(count)}


@router.patch("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: uuid.UUID,
    admin: AdminUser = Depends(require_permissions("notifications:read")),
    db: Session = Depends(get_db),
):
    notification = db.scalar(
        select(AdminNotification).where(
            AdminNotification.id == notification_id,
            AdminNotification.admin_id == admin.id,
        )
    )
    if not notification:
        raise HTTPException(404, "Notification not found.")
    if not notification.is_read:
        notification.is_read = True
        notification.read_at = datetime.now(timezone.utc)
        db.commit()
    return {"id": str(notification.id), "is_read": True}


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    admin: AdminUser = Depends(require_permissions("notifications:read")),
    db: Session = Depends(get_db),
):
    result = db.execute(
        update(AdminNotification)
        .where(
            AdminNotification.admin_id == admin.id,
            AdminNotification.is_read.is_(False),
        )
        .values(is_read=True, read_at=datetime.now(timezone.utc))
    )
    db.commit()
    return {"updated": int(result.rowcount or 0)}


# ---------------------------------------------------------------------------
# System Health & Settings
# ---------------------------------------------------------------------------

@router.get("/system/health")
def system_health(
    _admin: AdminUser = Depends(require_permissions("system:read")),
    db: Session = Depends(get_db),
):
    health_started_at = time.perf_counter()

    def executable_available(command: str) -> bool:
        return bool(command and (shutil.which(command) or Path(command).is_file()))

    db_ok = False
    db_latency_ms = None
    db_error = None
    try:
        t0 = time.perf_counter()
        db.execute(text("SELECT 1"))
        db_latency_ms = round((time.perf_counter() - t0) * 1000, 2)
        db_ok = True
    except SQLAlchemyError as exc:
        db_ok = False
        db_error = "Database connection is unavailable."
        logging.getLogger(__name__).warning(
            "System health database check failed (%s)",
            type(exc).__name__,
        )
        db.rollback()

    total_users = db.scalar(select(func.count(User.id))) if db_ok else None
    total_recordings = db.scalar(select(func.count(Recording.id))) if db_ok else None
    total_storage_bytes = (
        db.scalar(select(func.coalesce(func.sum(Recording.size_bytes), 0))) if db_ok else None
    )

    upload_path = Path(settings.UPLOAD_DIR)
    disk = None
    storage_error = None
    storage_status = "unavailable"
    try:
        upload_path.mkdir(parents=True, exist_ok=True)
        if not os.access(upload_path, os.W_OK):
            raise OSError("Configured upload directory is not writable.")
        disk = shutil.disk_usage(upload_path)
        storage_status = "available"
    except OSError as exc:
        storage_error = "Recording storage is unavailable or not writable."
        logging.getLogger(__name__).warning(
            "System health storage check failed (%s)",
            type(exc).__name__,
        )

    recent_errors = (
        db.scalars(select(ApiErrorLog).order_by(ApiErrorLog.created_at.desc()).limit(25)).all()
        if db_ok
        else []
    )

    if db_ok:
        day_col = func.date(ApiErrorLog.created_at).label("day")
        error_trends = db.execute(
            select(day_col, func.count(ApiErrorLog.id)).group_by(day_col).order_by(day_col.asc()).limit(30)
        ).all()
    else:
        error_trends = []

    job_status_counts = {}
    if db_ok:
        job_status_counts = {
            status: int(count)
            for status, count in db.execute(
                select(UpscaleJob.status, func.count(UpscaleJob.id)).group_by(UpscaleJob.status)
            ).all()
        }

    upscaler_backend = (settings.UPSCALER_STORAGE_BACKEND or "local").lower()
    if upscaler_backend == "supabase":
        upscaler_storage_status = (
            "configured_unverified"
            if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY
            else "not_configured"
        )
    elif upscaler_backend == "s3":
        upscaler_storage_status = (
            "configured_unverified" if settings.UPSCALER_S3_BUCKET else "not_configured"
        )
    else:
        upscaler_storage_status = storage_status

    import importlib.util

    pillow_available = importlib.util.find_spec("PIL") is not None
    realesrgan_available = executable_available(settings.REALESRGAN_BIN)
    ffmpeg_available = executable_available(settings.FFMPEG_BIN) and executable_available(settings.FFPROBE_BIN)
    video2x_available = executable_available(settings.VIDEO2X_BIN)

    ai_services = [
        {
            "name": "Gemini API",
            "status": "configured_unverified" if settings.GEMINI_API_KEY else "not_configured",
            "description": "API key configured; external connectivity not tested"
            if settings.GEMINI_API_KEY else "API key not configured",
        },
        {
            "name": "Image upscaler",
            "status": "available" if (realesrgan_available or pillow_available) else "unavailable",
            "description": (
                "Real-ESRGAN and Pillow runtime available."
                if realesrgan_available
                else "Pillow image upscaling engine available (Real-ESRGAN binary optional)."
                if pillow_available
                else "Pillow and Real-ESRGAN are not available on backend host."
            ),
        },
        {
            "name": "Video upscaler",
            "status": "available" if ffmpeg_available else "unavailable",
            "description": (
                "FFmpeg and Video2X runtime available."
                if (ffmpeg_available and video2x_available)
                else "FFmpeg video upscaling engine available (Video2X binary optional)."
                if ffmpeg_available
                else "FFmpeg executable not found on backend host."
            ),
        },
    ]

    def service_for_path(path: str) -> str:
        parts = path.strip("/").lower().split("/")
        route = parts[1] if len(parts) > 1 and parts[0] == "api" else parts[0]
        return {
            "admin": "Administration API",
            "ai": "AI services",
            "auth": "Authentication",
            "recordings": "Recording storage",
            "upscaler": "Upscaling",
        }.get(route, "Backend API")

    safe_errors = [
        {
            "id": str(error.id),
            "type": f"HTTP {error.status_code}",
            "service": service_for_path(error.path),
            "severity": "critical" if error.status_code >= 500 else "warning",
            "description": "An unexpected server error was recorded.",
            "created_at": error.created_at.isoformat() if error.created_at else None,
        }
        for error in recent_errors
    ]
    worker_configured = (
        settings.UPSCALER_WORKER_MODE == "celery"
        and bool(settings.CELERY_BROKER_URL.strip())
    )
    worker = (
        {
            "mode": settings.UPSCALER_WORKER_MODE,
            "status": "configured_unverified",
            "heartbeat_monitored": False,
            "queued_jobs": job_status_counts.get("queued", 0),
            "processing_jobs": job_status_counts.get("processing", 0),
            "failed_jobs": job_status_counts.get("failed", 0),
        }
        if db_ok and worker_configured
        else None
    )
    checked_at = datetime.now(timezone.utc)

    return {
        "api_status": "operational",
        "api_latency_ms": round((time.perf_counter() - health_started_at) * 1000, 2),
        "last_successful_at": checked_at.isoformat(),
        "database_status": "connected" if db_ok else "disconnected",
        "database_latency_ms": db_latency_ms,
        "database_error": db_error,
        "total_users": int(total_users) if total_users is not None else None,
        "total_recordings": int(total_recordings) if total_recordings is not None else None,
        "recordings_storage_bytes": int(total_storage_bytes) if total_storage_bytes is not None else None,
        "storage_provider": "Local server storage",
        "storage_status": storage_status,
        "storage_error": storage_error,
        "upscaler_storage_backend": upscaler_backend,
        "upscaler_storage_status": upscaler_storage_status,
        "disk_total_bytes": int(disk.total) if disk else None,
        "disk_used_bytes": int(disk.used) if disk else None,
        "disk_free_bytes": int(disk.free) if disk else None,
        "worker": worker,
        "ai_services": ai_services,
        "recent_errors": safe_errors,
        "error_trends": [{"date": str(r[0]), "errors": int(r[1])} for r in error_trends],
    }


@router.get("/settings")
def get_admin_settings(admin: AdminUser = Depends(require_permissions("settings:read"))):
    return {
        "admin": _admin_out(admin),
        "platform": {
            "active_user_window_minutes": settings.ACTIVE_USER_WINDOW_MINUTES,
            "max_upload_mb": settings.MAX_UPLOAD_MB,
            "admin_token_expire_minutes": settings.ADMIN_TOKEN_EXPIRE_MINUTES,
            "supabase_configured": bool(settings.SUPABASE_URL),
            "smtp_email_configured": email_delivery_configured(),
        },
    }


# ---------------------------------------------------------------------------
# CSV Exports (Admin-only, date-filtered)
# ---------------------------------------------------------------------------

@router.get("/export/users")
def export_users_csv(
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    search: str | None = Query(None, max_length=254),
    membership: str | None = Query(None),
    status: str | None = Query(None),
    activity_status: str | None = Query(None),
    admin: AdminUser = Depends(require_permissions("exports:users")),
    db: Session = Depends(get_db),
):
    first_page = list_users(
        search=search, membership=membership, status=status, activity_status=activity_status,
        start_date=start_date, end_date=end_date,
        sort_by="created_at", sort_dir="desc",
        page=1, page_size=100, _admin=admin, db=db,
    )
    users = list(first_page["items"])
    for page_number in range(2, first_page["total_pages"] + 1):
        page_data = list_users(
            search=search,
            membership=membership,
            status=status,
            activity_status=activity_status,
            start_date=start_date,
            end_date=end_date,
            sort_by="created_at",
            sort_dir="desc",
            page=page_number,
            page_size=100,
            _admin=admin,
            db=db,
        )
        users.extend(page_data["items"])

    db.add(AdminAuditLog(admin_id=admin.id, action="export_users_csv", target_type="export"))
    db.commit()
    rows = [
        [
            u["id"], u["full_name"], u["email"], u["status"], u["membership"],
            u["total_recordings"], u["total_duration_seconds"], u["storage_bytes"],
            u["preferred_resolution"] or "", u["last_login_at"] or "", u["created_at"] or "",
        ]
        for u in users
    ]
    return _csv_response(
        "vertexrecord_users.csv",
        ["User ID", "Full Name", "Email", "Status", "Membership", "Recordings", "Duration (s)", "Storage (bytes)", "Preferred Resolution", "Last Login", "Registered At"],
        rows,
    )


@router.get("/export/recordings")
def export_recordings_csv(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    admin: AdminUser = Depends(require_permissions("exports:analytics")),
    db: Session = Depends(get_db),
):
    data = get_recording_analytics(db, range, start_date, end_date)
    db.add(AdminAuditLog(admin_id=admin.id, action="export_recordings_csv", target_type="export"))
    db.commit()
    rows = [
        [d["date"], d["recordings"], d["duration_seconds"], d["storage_bytes"]]
        for d in data["daily_trend"]
    ]
    return _csv_response(
        "vertexrecord_recordings_analytics.csv",
        ["Date", "Recordings", "Total Duration (s)", "Total Storage (bytes)"],
        rows,
    )


@router.get("/export/recording-directory")
def export_recording_directory_csv(
    search: str | None = Query(None, max_length=255),
    resolution: str | None = Query(None),
    range_label: str | None = Query("30d", alias="range"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    admin: AdminUser = Depends(require_permissions("recordings:read")),
    db: Session = Depends(get_db),
):
    first_page = list_admin_recordings(
        search=search,
        resolution=resolution,
        range=range_label,
        start_date=start_date,
        end_date=end_date,
        sort_by="created_at",
        sort_dir="desc",
        page=1,
        page_size=100,
        _admin=admin,
        db=db,
    )
    recordings = list(first_page["items"])
    for page_number in range(2, first_page["total_pages"] + 1):
        page_data = list_admin_recordings(
            search=search,
            resolution=resolution,
            range=range_label,
            start_date=start_date,
            end_date=end_date,
            sort_by="created_at",
            sort_dir="desc",
            page=page_number,
            page_size=100,
            _admin=admin,
            db=db,
        )
        recordings.extend(page_data["items"])

    db.add(AdminAuditLog(admin_id=admin.id, action="export_recording_directory_csv", target_type="export"))
    db.commit()
    rows = [
        [
            item["id"], item["title"], item["user_name"], item["user_email"], item["resolution"],
            item["format"], item["duration_seconds"], item["size_bytes"], item["created_at"] or "",
        ]
        for item in recordings
    ]
    return _csv_response(
        "vertexrecord_recording_directory.csv",
        ["Recording ID", "Title", "User Name", "User Email", "Resolution", "Format", "Duration (s)", "Storage (bytes)", "Created At"],
        rows,
    )


@router.get("/export/resolutions")
def export_resolutions_csv(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    admin: AdminUser = Depends(require_permissions("exports:analytics")),
    db: Session = Depends(get_db),
):
    data = get_resolution_analytics(db, range, start_date, end_date)
    db.add(AdminAuditLog(admin_id=admin.id, action="export_resolutions_csv", target_type="export"))
    db.commit()
    rows = [
        [r["resolution"], r["sessions"], r["percentage"]]
        for r in data["actual_breakdown"]
    ]
    return _csv_response(
        "vertexrecord_resolutions.csv",
        ["Resolution", "Recordings", "Share (%)"],
        rows,
    )


@router.get("/export/subscriptions")
def export_subscriptions_csv(
    status: str | None = Query(None),
    plan_code: str | None = Query(None),
    search: str | None = Query(None, max_length=254),
    started_from: date | None = Query(None),
    started_to: date | None = Query(None),
    expires_from: date | None = Query(None),
    expires_to: date | None = Query(None),
    admin: AdminUser = Depends(require_permissions("exports:subscriptions")),
    db: Session = Depends(get_db),
):
    first_page = list_subscriptions(
        status=status,
        plan_code=plan_code,
        search=search,
        started_from=started_from,
        started_to=started_to,
        expires_from=expires_from,
        expires_to=expires_to,
        page=1,
        page_size=100,
        _admin=admin,
        db=db,
    )
    subscriptions = list(first_page["items"])
    for page_number in range(2, first_page["total_pages"] + 1):
        page_data = list_subscriptions(
            status=status,
            plan_code=plan_code,
            search=search,
            started_from=started_from,
            started_to=started_to,
            expires_from=expires_from,
            expires_to=expires_to,
            page=page_number,
            page_size=100,
            _admin=admin,
            db=db,
        )
        subscriptions.extend(page_data["items"])

    db.add(AdminAuditLog(admin_id=admin.id, action="export_subscriptions_csv", target_type="export"))
    db.commit()
    rows = [
        [s["user_name"], s["email"], s["plan_name"], s["billing_cycle"], s["subscription_status"], s["payment_status"], s["started_at"] or "", s["expires_at"] or ""]
        for s in subscriptions
    ]
    return _csv_response(
        "vertexrecord_subscriptions.csv",
        ["User Name", "Email", "Plan", "Billing Cycle", "Subscription Status", "Payment Status", "Started At", "Expires At"],
        rows,
    )


@router.get("/export/revenue")
def export_revenue_csv(
    status: str | None = Query(None),
    range_label: str | None = Query(None, alias="range"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    search: str | None = Query(None, max_length=255),
    admin: AdminUser = Depends(require_permissions("exports:payments")),
    db: Session = Depends(get_db),
):
    first_page = list_payments(
        status=status,
        range=range_label,
        start_date=start_date,
        end_date=end_date,
        search=search,
        page=1,
        page_size=100,
        _admin=admin,
        db=db,
    )
    payments = list(first_page["items"])
    for page_number in range(2, first_page["total_pages"] + 1):
        page_data = list_payments(
            status=status,
            range=range_label,
            start_date=start_date,
            end_date=end_date,
            search=search,
            page=page_number,
            page_size=100,
            _admin=admin,
            db=db,
        )
        payments.extend(page_data["items"])
    db.add(AdminAuditLog(admin_id=admin.id, action="export_revenue_csv", target_type="export"))
    db.commit()
    rows = [
        [
            p["id"], p["user_name"], p["email"], p["plan_name"] or "", p["subscription_id"] or "",
            p["amount_cents"] / 100.0, p["refunded_amount_cents"] / 100.0, p["currency"],
            p["status"], p["provider"] or "", p["provider_ref"] or "", p["paid_at"] or p["created_at"] or "",
        ]
        for p in payments
    ]
    return _csv_response(
        "vertexrecord_revenue.csv",
        ["Payment ID", "User Name", "Email", "Plan", "Subscription ID", "Amount", "Refunded", "Currency", "Status", "Provider", "Provider Reference", "Timestamp"],
        rows,
    )
