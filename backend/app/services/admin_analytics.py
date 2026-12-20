from datetime import datetime, timedelta, timezone
from typing import Any
from sqlalchemy import and_, case, distinct, func, select
from sqlalchemy.orm import Session
from ..config import settings
from ..models import (
    Payment,
    Recording,
    Subscription,
    SubscriptionPlan,
    User,
)


def resolve_date_window(
    preset: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> tuple[datetime | None, datetime, datetime | None, datetime | None, str]:
    """Return (start_dt, end_dt, prev_start_dt, prev_end_dt, label)."""
    now = datetime.now(timezone.utc)
    if start_date or end_date:
        s = _parse_iso_date(start_date, start_of_day=True) if start_date else None
        e = _parse_iso_date(end_date, start_of_day=False) if end_date else now
        if s and e and e > s:
            delta = e - s
            return s, e, s - delta, s, "custom"
        return s, e, None, None, "custom"

    p = (preset or "30d").lower()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if p == "today":
        return today_start, now, today_start - timedelta(days=1), today_start, "today"
    if p == "7d":
        s = now - timedelta(days=7)
        return s, now, s - timedelta(days=7), s, "7d"
    if p == "30d":
        s = now - timedelta(days=30)
        return s, now, s - timedelta(days=30), s, "30d"
    if p == "90d":
        s = now - timedelta(days=90)
        return s, now, s - timedelta(days=90), s, "90d"
    if p == "1y":
        s = now - timedelta(days=365)
        return s, now, s - timedelta(days=365), s, "1y"
    return None, now, None, None, "all"


def _parse_iso_date(value: str, start_of_day: bool = True) -> datetime:
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    if len(value) <= 10:
        if start_of_day:
            dt = dt.replace(hour=0, minute=0, second=0, microsecond=0)
        else:
            dt = dt.replace(hour=23, minute=59, second=59, microsecond=999999)
    return dt


def pct_growth(current: float | int, previous: float | int | None) -> float | None:
    if previous is None:
        return None
    if previous == 0:
        return 100.0 if current > 0 else 0.0
    return round(((current - previous) / previous) * 100.0, 1)


def _actual_resolution_case():
    return case(
        (and_(Recording.width == 1280, Recording.height == 720), "720p (1280x720)"),
        (and_(Recording.width == 1920, Recording.height == 1080), "1080p (1920x1080)"),
        (and_(Recording.width == 2560, Recording.height == 1440), "2K (2560x1440)"),
        (and_(Recording.width == 3840, Recording.height == 2160), "4K (3840x2160)"),
        else_="Other / Custom",
    )


def _time_filter(col, start_dt: datetime | None, end_dt: datetime):
    conds = [col <= end_dt]
    if start_dt is not None:
        conds.append(col >= start_dt)
    return and_(*conds)


def get_overview_metrics(
    db: Session,
    preset: str | None = "30d",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    start_dt, end_dt, prev_start, prev_end, range_label = resolve_date_window(preset, start_date, end_date)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = now - timedelta(days=7)
    month_start = now - timedelta(days=30)
    calendar_month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    year_start = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    active_cutoff = now - timedelta(minutes=settings.ACTIVE_USER_WINDOW_MINUTES)
    dau_cutoff = now - timedelta(hours=24)
    mau_cutoff = now - timedelta(days=30)

    # --- A. User Analytics ---
    total_users = db.scalar(select(func.count(User.id))) or 0
    logged_in_users = db.scalar(select(func.count(User.id)).where(User.last_login_at.is_not(None))) or 0
    currently_active_users = db.scalar(
        select(func.count(User.id)).where(
            User.status == "active",
            User.last_active_at >= active_cutoff,
        )
    ) or 0
    dau = db.scalar(select(func.count(User.id)).where(User.last_active_at >= dau_cutoff)) or 0
    mau = db.scalar(select(func.count(User.id)).where(User.last_active_at >= mau_cutoff)) or 0
    new_today = db.scalar(select(func.count(User.id)).where(User.created_at >= today_start)) or 0
    new_week = db.scalar(select(func.count(User.id)).where(User.created_at >= week_start)) or 0
    new_month = db.scalar(select(func.count(User.id)).where(User.created_at >= month_start)) or 0
    inactive_users = db.scalar(
        select(func.count(User.id)).where(
            (User.status == "suspended") | (User.last_active_at.is_(None)) | (User.last_active_at < mau_cutoff)
        )
    ) or 0

    new_in_range = db.scalar(
        select(func.count(User.id)).where(_time_filter(User.created_at, start_dt, end_dt))
    ) or 0
    new_prev_range = (
        db.scalar(select(func.count(User.id)).where(_time_filter(User.created_at, prev_start, prev_end))) or 0
        if prev_start and prev_end
        else None
    )

    # --- B. Recording Analytics ---
    rec_filter = _time_filter(Recording.created_at, start_dt, end_dt)
    rec_agg = db.execute(
        select(
            func.count(Recording.id),
            func.coalesce(func.sum(Recording.duration_seconds), 0),
            func.coalesce(func.avg(Recording.duration_seconds), 0.0),
            func.coalesce(func.sum(Recording.size_bytes), 0),
        ).where(rec_filter)
    ).one()
    total_recordings_all = db.scalar(select(func.count(Recording.id))) or 0
    total_storage_all_time = db.scalar(
        select(func.coalesce(func.sum(Recording.size_bytes), 0))
    ) or 0
    recordings_in_range = int(rec_agg[0] or 0)
    total_duration_seconds = int(rec_agg[1] or 0)
    avg_duration_seconds = round(float(rec_agg[2] or 0.0), 1)
    total_storage_bytes = int(rec_agg[3] or 0)
    avg_storage_per_user = round(total_storage_bytes / total_users, 1) if total_users > 0 else 0.0
    recordings_today = db.scalar(select(func.count(Recording.id)).where(Recording.created_at >= today_start)) or 0
    recordings_week = db.scalar(select(func.count(Recording.id)).where(Recording.created_at >= week_start)) or 0
    rec_prev_range = (
        db.scalar(select(func.count(Recording.id)).where(_time_filter(Recording.created_at, prev_start, prev_end))) or 0
        if prev_start and prev_end
        else None
    )

    activity_days: dict[str, dict[str, Any]] = {}
    registration_day = func.date(User.created_at)
    registration_rows = db.execute(
        select(registration_day, func.count(User.id))
        .where(_time_filter(User.created_at, start_dt, end_dt))
        .group_by(registration_day)
        .order_by(registration_day.asc())
    ).all()
    for day, count in registration_rows:
        activity_days.setdefault(str(day), {"date": str(day), "registrations": 0, "recordings": 0})
        activity_days[str(day)]["registrations"] = int(count)

    recording_day = func.date(Recording.created_at)
    recording_rows = db.execute(
        select(recording_day, func.count(Recording.id))
        .where(rec_filter)
        .group_by(recording_day)
        .order_by(recording_day.asc())
    ).all()
    for day, count in recording_rows:
        activity_days.setdefault(str(day), {"date": str(day), "registrations": 0, "recordings": 0})
        activity_days[str(day)]["recordings"] = int(count)

    # --- C. Resolution Analytics ---
    res_bucket = _actual_resolution_case().label("bucket")
    res_rows = db.execute(
        select(
            res_bucket,
            func.count(Recording.id),
            func.count(distinct(Recording.user_id)),
        )
        .where(rec_filter)
        .group_by(res_bucket)
        .order_by(func.count(Recording.id).desc())
    ).all()
    most_popular_res = res_rows[0][0] if res_rows else None
    resolution_breakdown = [
        {
            "resolution": row[0],
            "sessions": int(row[1]),
            "unique_users": int(row[2]),
            "percentage": round((row[1] / recordings_in_range) * 100.0, 1) if recordings_in_range > 0 else 0.0,
        }
        for row in res_rows
    ]

    # --- D. Premium Membership Analytics ---
    active_subs = db.scalar(select(func.count(Subscription.id)).where(Subscription.status == "active")) or 0
    cancelled_subs = db.scalar(select(func.count(Subscription.id)).where(Subscription.status == "cancelled")) or 0
    expired_subs = db.scalar(select(func.count(Subscription.id)).where(Subscription.status == "expired")) or 0
    pending_subs = db.scalar(select(func.count(Subscription.id)).where(Subscription.status == "pending")) or 0
    total_premium_subscribers = db.scalar(
        select(func.count(distinct(Subscription.user_id))).where(Subscription.status == "active")
    ) or 0
    new_premium_subs = db.scalar(
        select(func.count(Subscription.id)).where(_time_filter(Subscription.created_at, start_dt, end_dt))
    ) or 0
    total_free_users = max(0, total_users - total_premium_subscribers)
    conversion_rate = round((total_premium_subscribers / total_users) * 100.0, 2) if total_users > 0 else 0.0

    # MRR computed strictly from active subscriptions joined to their plan
    mrr_cents_rows = db.execute(
        select(SubscriptionPlan.billing_cycle, SubscriptionPlan.price_cents)
        .select_from(Subscription)
        .join(SubscriptionPlan, Subscription.plan_id == SubscriptionPlan.id)
        .where(Subscription.status == "active")
    ).all()
    mrr_cents = 0
    for cycle, price in mrr_cents_rows:
        mrr_cents += int(price / 12) if cycle == "annual" else int(price)

    # --- E. Revenue Overview (from persisted payment records) ---
    payment_record_count = db.scalar(select(func.count(Payment.id))) or 0
    total_rev_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_cents), 0)).where(Payment.status == "succeeded")
    ) or 0
    rev_today_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_cents), 0)).where(
            Payment.status == "succeeded", Payment.paid_at >= today_start
        )
    ) or 0
    rev_month_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_cents), 0)).where(
            Payment.status == "succeeded", Payment.paid_at >= calendar_month_start
        )
    ) or 0
    rev_year_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_cents), 0)).where(
            Payment.status == "succeeded", Payment.paid_at >= year_start
        )
    ) or 0
    monthly_plan_rev_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_cents), 0))
        .select_from(Payment)
        .join(SubscriptionPlan, Payment.plan_id == SubscriptionPlan.id)
        .where(Payment.status == "succeeded", SubscriptionPlan.billing_cycle == "monthly")
    ) or 0
    annual_plan_rev_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_cents), 0))
        .select_from(Payment)
        .join(SubscriptionPlan, Payment.plan_id == SubscriptionPlan.id)
        .where(Payment.status == "succeeded", SubscriptionPlan.billing_cycle == "annual")
    ) or 0
    refunds_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.refunded_amount_cents), 0)).where(
            Payment.refunded_amount_cents > 0
        )
    ) or 0
    rev_in_range_cents = db.scalar(
        select(func.coalesce(func.sum(Payment.amount_cents), 0)).where(
            Payment.status == "succeeded", _time_filter(Payment.created_at, start_dt, end_dt)
        )
    ) or 0
    rev_prev_range_cents = (
        db.scalar(
            select(func.coalesce(func.sum(Payment.amount_cents), 0)).where(
                Payment.status == "succeeded", _time_filter(Payment.created_at, prev_start, prev_end)
            )
        )
        or 0
        if prev_start and prev_end
        else None
    )

    return {
        "range": range_label,
        "active_window_minutes": settings.ACTIVE_USER_WINDOW_MINUTES,
        "users": {
            "total_registered": int(total_users),
            "total_logged_in": int(logged_in_users),
            "currently_active": int(currently_active_users),
            "dau": int(dau),
            "mau": int(mau),
            "new_today": int(new_today),
            "new_this_week": int(new_week),
            "new_this_month": int(new_month),
            "new_in_range": int(new_in_range),
            "growth_pct": pct_growth(new_in_range, new_prev_range),
            "inactive_users": int(inactive_users),
        },
        "recordings": {
            "total_all_time": int(total_recordings_all),
            "total_in_range": recordings_in_range,
            "total_sessions": recordings_in_range,
            "created_today": int(recordings_today),
            "created_this_week": int(recordings_week),
            "total_duration_seconds": total_duration_seconds,
            "avg_duration_seconds": avg_duration_seconds,
            "total_storage_bytes": total_storage_bytes,
            "total_storage_all_time_bytes": int(total_storage_all_time),
            "avg_storage_per_user_bytes": avg_storage_per_user,
            "growth_pct": pct_growth(recordings_in_range, rec_prev_range),
        },
        "resolutions": {
            "most_popular": most_popular_res,
            "breakdown": resolution_breakdown,
        },
        "subscriptions": {
            "total_premium_subscribers": int(total_premium_subscribers),
            "total_free_users": int(total_free_users),
            "new_subscriptions": int(new_premium_subs),
            "active_subscriptions": int(active_subs),
            "cancelled_subscriptions": int(cancelled_subs),
            "expired_subscriptions": int(expired_subs),
            "pending_subscriptions": int(pending_subs),
            "conversion_rate_pct": conversion_rate,
            "free_pct": round((total_free_users / total_users) * 100.0, 1) if total_users > 0 else 0.0,
            "premium_pct": round((total_premium_subscribers / total_users) * 100.0, 1) if total_users > 0 else 0.0,
            "mrr_cents": int(mrr_cents),
        },
        "revenue": {
            "total_revenue_cents": int(total_rev_cents),
            "revenue_today_cents": int(rev_today_cents),
            "revenue_this_month_cents": int(rev_month_cents),
            "revenue_this_year_cents": int(rev_year_cents),
            "monthly_subscription_revenue_cents": int(monthly_plan_rev_cents),
            "annual_subscription_revenue_cents": int(annual_plan_rev_cents),
            "refunds_cents": int(refunds_cents),
            "cancellations_count": int(cancelled_subs),
            "revenue_in_range_cents": int(rev_in_range_cents),
            "growth_pct": pct_growth(rev_in_range_cents, rev_prev_range_cents),
            "has_billing_data": payment_record_count > 0,
            "payment_record_count": int(payment_record_count),
        },
        "activity": {
            "daily_trend": [activity_days[day] for day in sorted(activity_days)],
        },
    }


def get_recording_analytics(
    db: Session,
    preset: str | None = "30d",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    start_dt, end_dt, _, _, range_label = resolve_date_window(preset, start_date, end_date)
    rec_filter = _time_filter(Recording.created_at, start_dt, end_dt)

    day_col = func.date(Recording.created_at).label("day")
    trend_rows = db.execute(
        select(
            day_col,
            func.count(Recording.id),
            func.coalesce(func.sum(Recording.duration_seconds), 0),
            func.coalesce(func.sum(Recording.size_bytes), 0),
        )
        .where(rec_filter)
        .group_by(day_col)
        .order_by(day_col.asc())
    ).all()

    total_count = db.scalar(select(func.count(Recording.id)).where(rec_filter)) or 0

    agg = db.execute(
        select(
            func.coalesce(func.avg(Recording.duration_seconds), 0.0),
            func.coalesce(func.sum(Recording.size_bytes), 0),
        ).where(rec_filter)
    ).one()

    return {
        "range": range_label,
        "total_recordings": int(total_count),
        "avg_duration_seconds": round(float(agg[0] or 0.0), 1),
        "total_storage_bytes": int(agg[1] or 0),
        "daily_trend": [
            {
                "date": str(r[0]),
                "recordings": int(r[1]),
                "duration_seconds": int(r[2]),
                "storage_bytes": int(r[3]),
            }
            for r in trend_rows
        ],
    }


def get_resolution_analytics(
    db: Session,
    preset: str | None = "30d",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    start_dt, end_dt, _, _, range_label = resolve_date_window(preset, start_date, end_date)
    rec_filter = _time_filter(Recording.created_at, start_dt, end_dt)

    actual_col = _actual_resolution_case().label("actual_res")
    total = db.scalar(select(func.count(Recording.id)).where(rec_filter)) or 0
    actual_rows = db.execute(
        select(actual_col, func.count(Recording.id))
        .where(rec_filter)
        .group_by(actual_col)
        .order_by(func.count(Recording.id).desc())
    ).all()
    counts = {str(row[0]): int(row[1]) for row in actual_rows}
    categories = (
        "720p (1280x720)",
        "1080p (1920x1080)",
        "2K (2560x1440)",
        "4K (3840x2160)",
        "Other / Custom",
    )

    return {
        "range": range_label,
        "total_sessions": int(total),
        "most_popular_actual": actual_rows[0][0] if actual_rows else None,
        "actual_breakdown": [
            {
                "resolution": resolution,
                "sessions": counts.get(resolution, 0),
                "percentage": round((counts.get(resolution, 0) / total) * 100.0, 1) if total > 0 else 0.0,
            }
            for resolution in categories
        ],
    }


def get_user_analytics(
    db: Session,
    preset: str | None = "30d",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    start_dt, end_dt, _, _, range_label = resolve_date_window(preset, start_date, end_date)
    day_col = func.date(User.created_at).label("day")
    reg_trend = db.execute(
        select(day_col, func.count(User.id))
        .where(_time_filter(User.created_at, start_dt, end_dt))
        .group_by(day_col)
        .order_by(day_col.asc())
    ).all()
    overview = get_overview_metrics(db, preset, start_date, end_date)
    return {
        "range": range_label,
        "summary": overview["users"],
        "registration_trend": [{"date": str(r[0]), "registrations": int(r[1])} for r in reg_trend],
    }


def get_revenue_analytics(
    db: Session,
    preset: str | None = "30d",
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    start_dt, end_dt, _, _, range_label = resolve_date_window(preset, start_date, end_date)
    pay_filter = _time_filter(Payment.created_at, start_dt, end_dt)

    # Monthly / daily revenue series from succeeded payments
    day_col = func.date(Payment.created_at).label("day")
    series_rows = db.execute(
        select(
            day_col,
            func.coalesce(func.sum(case((Payment.status == "succeeded", Payment.amount_cents), else_=0)), 0),
            func.coalesce(
                func.sum(case((Payment.refunded_amount_cents > 0, Payment.refunded_amount_cents), else_=0)),
                0,
            ),
        )
        .where(pay_filter)
        .group_by(day_col)
        .order_by(day_col.asc())
    ).all()

    plan_rows = db.execute(
        select(
            func.coalesce(SubscriptionPlan.name, "Unassigned"),
            func.coalesce(func.sum(Payment.amount_cents), 0),
            func.count(Payment.id),
        )
        .select_from(Payment)
        .outerjoin(SubscriptionPlan, Payment.plan_id == SubscriptionPlan.id)
        .where(pay_filter, Payment.status == "succeeded")
        .group_by(SubscriptionPlan.name)
    ).all()

    status_counts = db.execute(
        select(
            Payment.status,
            func.count(Payment.id),
            func.coalesce(func.sum(Payment.amount_cents), 0),
            func.coalesce(func.sum(Payment.refunded_amount_cents), 0),
        )
        .where(pay_filter)
        .group_by(Payment.status)
    ).all()

    refund_summary = db.execute(
        select(
            func.count(Payment.id),
            func.coalesce(func.sum(Payment.refunded_amount_cents), 0),
        ).where(pay_filter, Payment.refunded_amount_cents > 0)
    ).one()

    overview = get_overview_metrics(db, preset, start_date, end_date)

    return {
        "range": range_label,
        "summary": overview["revenue"],
        "daily_series": [
            {"date": str(r[0]), "revenue_cents": int(r[1]), "refunds_cents": int(r[2])}
            for r in series_rows
        ],
        "by_plan": [
            {"plan": r[0], "revenue_cents": int(r[1]), "transactions": int(r[2])}
            for r in plan_rows
        ],
        "status_breakdown": [
            {
                "status": r[0],
                "count": int(r[1]),
                "amount_cents": int(r[2]),
                "refunded_amount_cents": int(r[3]),
            }
            for r in status_counts
        ],
        "refunds": {
            "count": int(refund_summary[0]),
            "amount_cents": int(refund_summary[1]),
        },
    }
