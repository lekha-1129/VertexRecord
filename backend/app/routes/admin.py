import csv
import io
import math
import shutil
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, field_validator
from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session
from ..config import settings
from ..database import get_db
from ..models import (
    ActivityLog,
    AdminAuditLog,
    AdminUser,
    ApiErrorLog,
    LoginHistory,
    Payment,
    Recording,
    Subscription,
    SubscriptionPlan,
    User,
)
from ..security import (
    create_admin_token,
    get_current_admin,
    verify_password,
)
from ..services.admin_analytics import (
    get_overview_metrics,
    get_recording_analytics,
    get_resolution_analytics,
    get_revenue_analytics,
    get_user_analytics,
    resolve_date_window,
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


def _admin_out(admin: AdminUser) -> dict:
    return {
        "id": str(admin.id),
        "full_name": admin.full_name,
        "email": admin.email,
        "role": admin.role,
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


# ---------------------------------------------------------------------------
# Overview & Analytics
# ---------------------------------------------------------------------------

@router.get("/dashboard/overview")
def dashboard_overview(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return get_overview_metrics(db, range, start_date, end_date)


@router.get("/analytics/users")
def analytics_users(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return get_user_analytics(db, range, start_date, end_date)


@router.get("/analytics/recordings")
def analytics_recordings(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return get_recording_analytics(db, range, start_date, end_date)


@router.get("/analytics/resolutions")
def analytics_resolutions(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return get_resolution_analytics(db, range, start_date, end_date)


@router.get("/analytics/revenue")
def analytics_revenue(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    _admin: AdminUser = Depends(get_current_admin),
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
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    sort_by: str = Query("created_at"),
    sort_dir: str = Query("desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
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
        stmt = stmt.where(or_(User.full_name.ilike(pattern), User.email.ilike(pattern)))
    if status in {"active", "suspended"}:
        stmt = stmt.where(User.status == status)
    if membership == "premium":
        stmt = stmt.where(User.id.in_(active_sub_users))
    elif membership == "free":
        stmt = stmt.where(User.id.not_in(active_sub_users))

    if start_date or end_date:
        s_dt, e_dt, _, _, _ = resolve_date_window(None, start_date, end_date)
        if s_dt:
            stmt = stmt.where(User.created_at >= s_dt)
        stmt = stmt.where(User.created_at <= e_dt)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0

    sort_col = User.last_login_at if sort_by == "last_login_at" else User.created_at
    stmt = stmt.order_by(sort_col.asc() if sort_dir.lower() == "asc" else sort_col.desc())
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)

    rows = db.execute(stmt).all()
    user_ids = [r[0].id for r in rows]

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
    }


@router.get("/users/{user_id}")
def get_user_detail(
    user_id: uuid.UUID,
    _admin: AdminUser = Depends(get_current_admin),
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
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")

    old_status = getattr(user, "status", "active")
    user.status = payload.status
    action_label = "user_suspended" if payload.status == "suspended" else "user_reactivated"
    reason_suffix = f" (Reason: {payload.reason})" if payload.reason else ""

    db.add(
        ActivityLog(
            user_id=user.id,
            event_type=action_label,
            description=f"Account {payload.status} by admin {admin.email}{reason_suffix}",
            severity="warning" if payload.status == "suspended" else "info",
        )
    )
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            action=action_label,
            target_type="user",
            target_id=str(user.id),
            details=f"Changed status from {old_status} to {payload.status}{reason_suffix}",
        )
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
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _admin: AdminUser = Depends(get_current_admin),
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

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(Subscription.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()

    # Latest payment status per subscription
    sub_ids = [s.id for s, _, _ in rows]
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
    }


@router.get("/payments")
def list_payments(
    status: str | None = Query(None),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    search: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _admin: AdminUser = Depends(get_current_admin),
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
    if start_date or end_date:
        s_dt, e_dt, _, _, _ = resolve_date_window(None, start_date, end_date)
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
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    stmt = select(ActivityLog, User).outerjoin(User, ActivityLog.user_id == User.id)
    if event_type:
        stmt = stmt.where(ActivityLog.event_type == event_type)
    if severity:
        stmt = stmt.where(ActivityLog.severity == severity)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(ActivityLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()

    return {
        "items": [
            {
                "id": str(act.id),
                "event_type": act.event_type,
                "description": act.description,
                "severity": act.severity,
                "user_id": str(u.id) if u else None,
                "user_name": u.full_name if u else None,
                "user_email": u.email if u else None,
                "created_at": act.created_at.isoformat() if act.created_at else None,
            }
            for act, u in rows
        ],
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


@router.get("/notifications")
def list_notifications(
    limit: int = Query(15, ge=1, le=50),
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(ActivityLog, User)
        .outerjoin(User, ActivityLog.user_id == User.id)
        .where(ActivityLog.severity.in_(["warning", "critical"]))
        .order_by(ActivityLog.created_at.desc())
        .limit(limit)
    ).all()

    return {
        "items": [
            {
                "id": str(act.id),
                "event_type": act.event_type,
                "description": act.description,
                "severity": act.severity,
                "user_email": u.email if u else None,
                "created_at": act.created_at.isoformat() if act.created_at else None,
            }
            for act, u in rows
        ]
    }


# ---------------------------------------------------------------------------
# System Health & Settings
# ---------------------------------------------------------------------------

@router.get("/system/health")
def system_health(
    _admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    db_ok = False
    db_latency_ms = None
    try:
        t0 = time.perf_counter()
        db.execute(text("SELECT 1"))
        db_latency_ms = round((time.perf_counter() - t0) * 1000, 2)
        db_ok = True
    except Exception:
        db_ok = False

    total_users = db.scalar(select(func.count(User.id))) or 0
    total_recordings = db.scalar(select(func.count(Recording.id))) or 0
    total_storage_bytes = db.scalar(select(func.coalesce(func.sum(Recording.size_bytes), 0))) or 0

    upload_path = Path(settings.UPLOAD_DIR)
    upload_path.mkdir(parents=True, exist_ok=True)
    disk = shutil.disk_usage(upload_path)

    recent_errors = db.scalars(
        select(ApiErrorLog).order_by(ApiErrorLog.created_at.desc()).limit(25)
    ).all()

    day_col = func.date(ApiErrorLog.created_at).label("day")
    error_trends = db.execute(
        select(day_col, func.count(ApiErrorLog.id)).group_by(day_col).order_by(day_col.asc()).limit(30)
    ).all()

    return {
        "api_status": "operational",
        "database_status": "connected" if db_ok else "disconnected",
        "database_latency_ms": db_latency_ms,
        "total_users": int(total_users),
        "total_recordings": int(total_recordings),
        "recordings_storage_bytes": int(total_storage_bytes),
        "disk_total_bytes": int(disk.total),
        "disk_used_bytes": int(disk.used),
        "disk_free_bytes": int(disk.free),
        "recent_errors": [
            {
                "id": str(e.id),
                "method": e.method,
                "path": e.path,
                "status_code": e.status_code,
                "detail": e.detail,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in recent_errors
        ],
        "error_trends": [{"date": str(r[0]), "errors": int(r[1])} for r in error_trends],
    }


@router.get("/settings")
def get_admin_settings(admin: AdminUser = Depends(get_current_admin)):
    return {
        "admin": _admin_out(admin),
        "platform": {
            "active_user_window_minutes": settings.ACTIVE_USER_WINDOW_MINUTES,
            "max_upload_mb": settings.MAX_UPLOAD_MB,
            "admin_token_expire_minutes": settings.ADMIN_TOKEN_EXPIRE_MINUTES,
            "supabase_configured": bool(settings.SUPABASE_URL),
        },
    }


# ---------------------------------------------------------------------------
# CSV Exports (Admin-only, date-filtered)
# ---------------------------------------------------------------------------

@router.get("/export/users")
def export_users_csv(
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    res = list_users(
        search=None, membership=None, status=None,
        start_date=start_date, end_date=end_date,
        sort_by="created_at", sort_dir="desc",
        page=1, page_size=100, _admin=admin, db=db,
    )
    db.add(AdminAuditLog(admin_id=admin.id, action="export_users_csv", target_type="export"))
    db.commit()
    rows = [
        [
            u["id"], u["full_name"], u["email"], u["status"], u["membership"],
            u["total_recordings"], u["total_duration_seconds"], u["storage_bytes"],
            u["preferred_resolution"] or "", u["last_login_at"] or "", u["created_at"] or "",
        ]
        for u in res["items"]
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
    admin: AdminUser = Depends(get_current_admin),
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


@router.get("/export/resolutions")
def export_resolutions_csv(
    range: str | None = Query("30d"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    data = get_resolution_analytics(db, range, start_date, end_date)
    db.add(AdminAuditLog(admin_id=admin.id, action="export_resolutions_csv", target_type="export"))
    db.commit()
    rows = [
        [r["resolution"], r["sessions"], r["unique_users"], r["percentage"]]
        for r in data["actual_breakdown"]
    ]
    return _csv_response(
        "vertexrecord_resolutions.csv",
        ["Actual Resolution", "Sessions", "Unique Users", "Percentage (%)"],
        rows,
    )


@router.get("/export/subscriptions")
def export_subscriptions_csv(
    status: str | None = Query(None),
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    data = list_subscriptions(status=status, plan_code=None, search=None, page=1, page_size=100, _admin=admin, db=db)
    db.add(AdminAuditLog(admin_id=admin.id, action="export_subscriptions_csv", target_type="export"))
    db.commit()
    rows = [
        [s["user_name"], s["email"], s["plan_name"], s["billing_cycle"], s["subscription_status"], s["payment_status"], s["started_at"] or "", s["expires_at"] or ""]
        for s in data["items"]
    ]
    return _csv_response(
        "vertexrecord_subscriptions.csv",
        ["User Name", "Email", "Plan", "Billing Cycle", "Subscription Status", "Payment Status", "Started At", "Expires At"],
        rows,
    )


@router.get("/export/revenue")
def export_revenue_csv(
    status: str | None = Query(None),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    data = list_payments(status=status, start_date=start_date, end_date=end_date, search=None, page=1, page_size=100, _admin=admin, db=db)
    db.add(AdminAuditLog(admin_id=admin.id, action="export_revenue_csv", target_type="export"))
    db.commit()
    rows = [
        [p["id"], p["user_name"], p["email"], p["plan_name"] or "", p["amount_cents"] / 100.0, p["refunded_amount_cents"] / 100.0, p["currency"], p["status"], p["provider"] or "", p["paid_at"] or p["created_at"] or ""]
        for p in data["items"]
    ]
    return _csv_response(
        "vertexrecord_revenue.csv",
        ["Payment ID", "User Name", "Email", "Plan", "Amount", "Refunded", "Currency", "Status", "Provider", "Timestamp"],
        rows,
    )
