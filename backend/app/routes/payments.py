import hashlib
import hmac
import uuid
from datetime import datetime, timedelta, timezone
import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..config import settings
from ..database import get_db
from ..middleware.auth import verify_supabase_or_local_jwt
from ..models import ActivityLog, Payment, Subscription, SubscriptionPlan, User
from ..services.admin_notifications import notify_admins

router = APIRouter(prefix="/api/payments", tags=["payments"])

FREE_STORAGE_LIMIT_BYTES = 500 * 1024 * 1024       # 500 MB
PRO_STORAGE_LIMIT_BYTES = 10 * 1024 * 1024 * 1024  # 10 GB

DEFAULT_PLANS = [
    {
        "code": "pro_monthly",
        "name": "Vertex Pro Monthly",
        "billing_cycle": "monthly",
        "price_cents": 49900,  # ₹499.00
        "currency": "INR",
    },
    {
        "code": "pro_annual",
        "name": "Vertex Pro Annual",
        "billing_cycle": "annual",
        "price_cents": 499900,  # ₹4,999.00
        "currency": "INR",
    },
]


class CreateOrderIn(BaseModel):
    plan_code: str = "pro_monthly"
    email: str | None = None
    full_name: str | None = None


class VerifyPaymentIn(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    plan_code: str = "pro_monthly"
    email: str | None = None
    full_name: str | None = None


def ensure_default_plans(db: Session) -> list[SubscriptionPlan]:
    plans = db.scalars(
        select(SubscriptionPlan).where(SubscriptionPlan.is_active.is_(True)).order_by(SubscriptionPlan.price_cents.asc())
    ).all()
    if plans:
        return list(plans)

    created: list[SubscriptionPlan] = []
    for item in DEFAULT_PLANS:
        existing = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == item["code"]))
        if existing:
            existing.is_active = True
            created.append(existing)
        else:
            p = SubscriptionPlan(
                code=item["code"],
                name=item["name"],
                billing_cycle=item["billing_cycle"],
                price_cents=item["price_cents"],
                currency=settings.RAZORPAY_CURRENCY or item["currency"],
                is_active=True,
            )
            db.add(p)
            created.append(p)
    db.commit()
    for p in created:
        db.refresh(p)
    return created


def ensure_user_row(db: Session, user_id: uuid.UUID, email: str | None = None, full_name: str | None = None) -> User:
    user = db.get(User, user_id)
    if user:
        if email and user.email.endswith("@local.invalid"):
            user.email = email.strip().lower()[:120]
        if full_name and user.full_name == "Vertex User":
            user.full_name = full_name.strip()[:80]
        return user

    clean_email = (email or "").strip().lower()[:120] or f"user-{str(user_id)[:8]}@local.invalid"
    # Avoid unique email collision if an earlier row used the same email
    conflict = db.scalar(select(User).where(User.email == clean_email))
    if conflict and conflict.id != user_id:
        clean_email = f"user-{str(user_id)[:8]}-{clean_email}"[:120]

    user = User(
        id=user_id,
        full_name=(full_name or "Vertex User").strip()[:80],
        email=clean_email,
        password_hash="supabase-auth",
        status="active",
    )
    db.add(user)
    db.flush()
    return user


def _plan_out(p: SubscriptionPlan) -> dict:
    return {
        "id": str(p.id),
        "code": p.code,
        "name": p.name,
        "billing_cycle": p.billing_cycle,
        "price_cents": p.price_cents,
        "currency": p.currency,
    }


def _get_active_subscription(db: Session, user_id: uuid.UUID) -> Subscription | None:
    now = datetime.now(timezone.utc)
    subs = db.scalars(
        select(Subscription)
        .where(Subscription.user_id == user_id, Subscription.status == "active")
        .order_by(Subscription.expires_at.desc())
    ).all()
    for sub in subs:
        exp = sub.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp > now:
            return sub
    return None


@router.get("/plans")
def list_plans(db: Session = Depends(get_db)):
    plans = ensure_default_plans(db)
    return {
        "key_id": settings.RAZORPAY_KEY_ID,
        "currency": settings.RAZORPAY_CURRENCY or "INR",
        "plans": [_plan_out(p) for p in plans],
    }


@router.get("/me")
def my_subscription(
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    ensure_default_plans(db)
    sub = _get_active_subscription(db, user_id)
    plan = db.get(SubscriptionPlan, sub.plan_id) if sub else None
    is_premium = sub is not None

    payments = db.scalars(
        select(Payment)
        .where(Payment.user_id == user_id)
        .order_by(Payment.created_at.desc())
        .limit(10)
    ).all()

    return {
        "is_premium": is_premium,
        "storage_limit_bytes": PRO_STORAGE_LIMIT_BYTES if is_premium else FREE_STORAGE_LIMIT_BYTES,
        "subscription": (
            {
                "id": str(sub.id),
                "status": sub.status,
                "started_at": sub.started_at.isoformat(),
                "expires_at": sub.expires_at.isoformat(),
                "auto_renew": sub.auto_renew,
                "plan": _plan_out(plan) if plan else None,
            }
            if sub
            else None
        ),
        "recent_payments": [
            {
                "id": str(p.id),
                "amount_cents": p.amount_cents,
                "currency": p.currency,
                "status": p.status,
                "provider": p.provider,
                "provider_ref": p.provider_ref,
                "paid_at": p.paid_at.isoformat() if p.paid_at else None,
                "created_at": p.created_at.isoformat(),
            }
            for p in payments
        ],
    }


@router.post("/create-order")
async def create_razorpay_order(
    data: CreateOrderIn,
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
        raise HTTPException(503, "Razorpay keys are not configured on the server")

    ensure_default_plans(db)
    plan = db.scalar(
        select(SubscriptionPlan).where(
            SubscriptionPlan.code == data.plan_code,
            SubscriptionPlan.is_active.is_(True),
        )
    )
    if not plan:
        raise HTTPException(404, "Selected subscription plan was not found")

    ensure_user_row(db, user_id, data.email, data.full_name)

    receipt = f"vr_{str(user_id)[:8]}_{int(datetime.now(timezone.utc).timestamp())}"
    payload = {
        "amount": int(plan.price_cents),
        "currency": plan.currency or settings.RAZORPAY_CURRENCY or "INR",
        "receipt": receipt[:40],
        "notes": {
            "user_id": str(user_id),
            "plan_code": plan.code,
        },
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://api.razorpay.com/v1/orders",
            json=payload,
            auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
        )

    if resp.status_code >= 400:
        err_msg = "Failed to create Razorpay order"
        try:
            err_json = resp.json()
            err_msg = err_json.get("error", {}).get("description") or err_msg
        except Exception:
            pass
        raise HTTPException(502, err_msg)

    order = resp.json()
    payment = Payment(
        user_id=user_id,
        plan_id=plan.id,
        amount_cents=plan.price_cents,
        currency=plan.currency,
        status="pending",
        provider="razorpay",
        provider_ref=order.get("id"),
    )
    db.add(payment)
    db.commit()

    return {
        "order_id": order["id"],
        "amount": order["amount"],
        "currency": order["currency"],
        "key_id": settings.RAZORPAY_KEY_ID,
        "plan": _plan_out(plan),
    }


@router.post("/verify")
def verify_razorpay_payment(
    data: VerifyPaymentIn,
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    if not settings.RAZORPAY_KEY_SECRET:
        raise HTTPException(503, "Razorpay secret is not configured")

    ensure_default_plans(db)
    user = ensure_user_row(db, user_id, data.email, data.full_name)

    expected = hmac.new(
        settings.RAZORPAY_KEY_SECRET.encode("utf-8"),
        f"{data.razorpay_order_id}|{data.razorpay_payment_id}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    payment = db.scalar(
        select(Payment)
        .where(Payment.user_id == user_id, Payment.provider_ref == data.razorpay_order_id)
        .order_by(Payment.created_at.desc())
    )

    if not hmac.compare_digest(expected, data.razorpay_signature):
        if payment:
            payment.status = "failed"
        db.add(
            ActivityLog(
                user_id=user_id,
                event_type="payment_failed",
                description="Razorpay payment signature verification failed",
                severity="warning",
            )
        )
        db.commit()
        raise HTTPException(400, "Payment signature verification failed")

    plan = db.scalar(select(SubscriptionPlan).where(SubscriptionPlan.code == data.plan_code))
    if not plan and payment and payment.plan_id:
        plan = db.get(SubscriptionPlan, payment.plan_id)
    if not plan:
        raise HTTPException(404, "Subscription plan not found")

    now = datetime.now(timezone.utc)
    duration_days = 365 if plan.billing_cycle == "annual" else 30

    active_sub = _get_active_subscription(db, user_id)
    if active_sub:
        base_exp = active_sub.expires_at
        if base_exp.tzinfo is None:
            base_exp = base_exp.replace(tzinfo=timezone.utc)
        active_sub.plan_id = plan.id
        active_sub.expires_at = max(base_exp, now) + timedelta(days=duration_days)
        active_sub.status = "active"
        sub = active_sub
    else:
        sub = Subscription(
            user_id=user_id,
            plan_id=plan.id,
            status="active",
            started_at=now,
            expires_at=now + timedelta(days=duration_days),
            auto_renew=False,
        )
        db.add(sub)
        db.flush()

    if payment:
        payment.subscription_id = sub.id
        payment.plan_id = plan.id
        payment.status = "succeeded"
        payment.provider = "razorpay"
        payment.provider_ref = data.razorpay_payment_id
        payment.paid_at = now
    else:
        payment = Payment(
            user_id=user_id,
            subscription_id=sub.id,
            plan_id=plan.id,
            amount_cents=plan.price_cents,
            currency=plan.currency,
            status="succeeded",
            provider="razorpay",
            provider_ref=data.razorpay_payment_id,
            paid_at=now,
        )
        db.add(payment)

    db.add(
        ActivityLog(
            user_id=user_id,
            event_type="payment_succeeded",
            description=f"Upgraded to {plan.name} via Razorpay ({data.razorpay_payment_id})",
            severity="info",
        )
    )
    notify_admins(
        db,
        title="New Pro subscription",
        message=f"{user.email} upgraded to {plan.name} ({plan.currency} {plan.price_cents / 100:.2f}).",
        category="revenue",
        severity="info",
        source_event=f"razorpay:{data.razorpay_payment_id}",
        recipient_roles={"admin", "super_admin"},
        related_entity_id=str(payment.id),
        href="/admin/revenue",
    )
    db.commit()
    db.refresh(sub)

    return {
        "status": "succeeded",
        "is_premium": True,
        "storage_limit_bytes": PRO_STORAGE_LIMIT_BYTES,
        "subscription": {
            "id": str(sub.id),
            "status": sub.status,
            "started_at": sub.started_at.isoformat(),
            "expires_at": sub.expires_at.isoformat(),
            "plan": _plan_out(plan),
        },
    }
