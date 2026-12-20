from datetime import datetime, timedelta, timezone
import smtplib
import uuid
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.config import settings
from app.routes import auth
from app.models import (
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
    User,
)
from app.routes.admin import router
from app.security import get_current_admin


@pytest.fixture
def admin_client(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    test_session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    now = datetime.now(timezone.utc)

    with test_session() as db:
        admin = AdminUser(
            full_name="Test Administrator",
            email="admin@example.test",
            password_hash="not-used",
            role="super_admin",
            is_active=True,
        )
        db.add(admin)
        db.commit()
        db.refresh(admin)

    app = FastAPI()
    app.include_router(router)
    app.include_router(auth.router)

    def override_db():
        with test_session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_admin] = lambda: admin
    monkeypatch.setattr(settings, "INITIAL_ADMIN_EMAIL", "admin@example.test")
    monkeypatch.setattr(settings, "FRONTEND_BASE_URL", "http://localhost:5173")
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    monkeypatch.setattr(settings, "SMTP_USERNAME", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "")

    with TestClient(app) as client:
        yield client, test_session, admin, now

    Base.metadata.drop_all(engine)
    engine.dispose()


def create_user(db, name="Test User", email="user@example.test", status="active", last_active=None):
    user = User(
        full_name=name,
        email=email,
        password_hash="not-used",
        status=status,
        last_active_at=last_active,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_user_list_reports_distinct_account_and_recent_activity_counts(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        create_user(db, last_active=now)
        create_user(
            db,
            name="Suspended User",
            email="suspended@example.test",
            status="suspended",
            last_active=now - timedelta(days=40),
        )

    response = client.get("/api/admin/users")

    assert response.status_code == 200
    summary = response.json()["status_summary"]
    assert summary["total_registered"] == 2
    assert summary["active_accounts"] == 1
    assert summary["suspended_accounts"] == 1
    assert summary["recently_active"] == 1


def test_user_list_can_filter_inactive_accounts_and_search_by_id(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        inactive_user = create_user(db, last_active=now - timedelta(days=31))
        create_user(db, name="Recently Active", email="recent@example.com", last_active=now)
        inactive_id = str(inactive_user.id)

    response = client.get("/api/admin/users", params={"activity_status": "inactive"})
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [inactive_id]
    assert response.json()["status_summary"]["inactive_users"] == 1

    search_response = client.get("/api/admin/users", params={"search": inactive_id})
    assert search_response.status_code == 200
    assert [item["id"] for item in search_response.json()["items"]] == [inactive_id]


def test_activity_filters_and_distinguishes_user_system_and_admin_events(admin_client):
    client, test_session, admin, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        db.add_all(
            [
                ActivityLog(
                    user_id=user.id,
                    event_type="user_login",
                    description="User logged in",
                    severity="info",
                    created_at=now,
                ),
                ActivityLog(
                    user_id=user.id,
                    event_type="account_locked",
                    description="Account locked after repeated failed logins",
                    severity="warning",
                    created_at=now - timedelta(minutes=1),
                ),
                ActivityLog(
                    user_id=user.id,
                    event_type="user_suspended",
                    description="Account suspended by admin",
                    severity="warning",
                    created_at=now - timedelta(minutes=2),
                ),
                LoginHistory(
                    user_id=user.id,
                    ip_address="127.0.0.1",
                    success=False,
                    created_at=now - timedelta(minutes=3),
                ),
                AdminAuditLog(
                    admin_id=admin.id,
                    action="user_suspended",
                    target_type="user",
                    target_id=str(user.id),
                    details="Changed status from active to suspended",
                    created_at=now - timedelta(minutes=2),
                ),
            ]
        )
        db.commit()
        user_id = str(user.id)

    response = client.get(
        "/api/admin/activity",
        params={
            "user_id": user_id,
            "search": "user@example.test",
            "start_date": now.date().isoformat(),
            "end_date": now.date().isoformat(),
            "page_size": 10,
        },
    )

    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 4
    assert {item["source"] for item in items} == {"user", "system", "administrator"}
    assert [item["event_type"] for item in items].count("user_suspended") == 1
    assert any(item["event_type"] == "login_failed" for item in items)

    user_activity = client.get("/api/admin/user-activity", params={"user_id": user_id}).json()["items"]
    assert {item["event_type"] for item in user_activity} == {"user_login", "login_failed"}
    assert all(item["source"] == "user" for item in user_activity)


def test_activity_rejects_reversed_date_range(admin_client):
    client, _, _, _ = admin_client

    response = client.get(
        "/api/admin/activity",
        params={"start_date": "2026-12-20", "end_date": "2026-12-19"},
    )

    assert response.status_code == 422


def test_status_change_persists_and_is_attributed_to_administrator(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        user_id = str(user.id)

    response = client.patch(
        f"/api/admin/users/{user_id}/status",
        json={"status": "suspended", "reason": "Policy review"},
    )

    assert response.status_code == 200
    with test_session() as db:
        assert db.get(User, uuid.UUID(user_id)).status == "suspended"

    events = client.get("/api/admin/activity", params={"user_id": user_id}).json()["items"]
    suspension_events = [event for event in events if event["event_type"] == "user_suspended"]
    assert len(suspension_events) == 1
    assert suspension_events[0]["source"] == "administrator"


def test_premium_directory_includes_reliable_recording_usage(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        plan = SubscriptionPlan(
            code="premium-monthly",
            name="Premium Monthly",
            billing_cycle="monthly",
            price_cents=1200,
            currency="USD",
        )
        db.add(plan)
        db.flush()
        db.add(
            Subscription(
                user_id=user.id,
                plan_id=plan.id,
                status="active",
                started_at=now,
                expires_at=now + timedelta(days=30),
                auto_renew=True,
            )
        )
        db.add(
            Recording(
                user_id=user.id,
                title="Saved video",
                quality="1080p",
                duration_seconds=90,
                size_bytes=4096,
                mime_type="video/webm",
                file_name="saved.webm",
            )
        )
        db.commit()

    response = client.get("/api/admin/subscriptions")

    assert response.status_code == 200
    body = response.json()
    assert body["member_summary"]["total_members"] == 1
    assert body["member_summary"]["active_members"] == 1
    assert body["items"][0]["recording_usage"] == {
        "recordings": 1,
        "duration_seconds": 90,
        "storage_bytes": 4096,
    }


def test_user_export_includes_all_filtered_pages(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        db.add_all(
            [
                User(
                    full_name=f"Export User {index}",
                    email=f"export{index}@example.test",
                    password_hash="not-used",
                    status="active",
                    created_at=now,
                )
                for index in range(101)
            ]
        )
        db.commit()

    response = client.get("/api/admin/export/users", params={"search": "Export User"})

    assert response.status_code == 200
    assert len(response.text.strip().splitlines()) == 102


def test_analyst_can_read_aggregate_analytics_but_not_user_directory(admin_client):
    client, _, admin, _ = admin_client
    admin.role = "analyst"

    assert client.get("/api/admin/dashboard/overview").status_code == 200
    assert client.get("/api/admin/users").status_code == 403
    assert client.get("/api/admin/admin-activity").status_code == 403
    assert client.get("/api/admin/system/health").status_code == 403
    assert client.patch(
        f"/api/admin/users/{uuid.uuid4()}/status",
        json={"status": "suspended"},
    ).status_code == 403


def test_admin_invitation_activation_is_hashed_expiring_and_single_use(admin_client):
    client, test_session, _, now = admin_client
    invited = client.post(
        "/api/admin/administrators/invitations",
        json={
            "full_name": "New Analyst",
            "email": "new-analyst@example.com",
            "role": "analyst",
        },
    )
    assert invited.status_code == 201, invited.text
    body = invited.json()
    token = parse_qs(urlparse(body["activation_url"]).fragment)["token"][0]
    expires_at = datetime.fromisoformat(body["expires_at"])
    assert timedelta(hours=47) < expires_at - now < timedelta(hours=49)

    with test_session() as db:
        invitation = db.get(AdminInvitation, uuid.UUID(body["id"]))
        assert invitation.token_hash != token
        assert len(invitation.token_hash) == 64

    activation = client.post(
        "/api/admin/administrators/activate",
        json={"token": token, "password": "StrongPass9!"},
    )
    assert activation.status_code == 200
    assert client.post(
        "/api/admin/administrators/activate",
        json={"token": token, "password": "StrongPass9!"},
    ).status_code == 400

    administrators = client.get("/api/admin/administrators").json()["administrators"]
    new_admin = next(item for item in administrators if item["email"] == "new-analyst@example.com")
    assert new_admin["role"] == "analyst"
    assert new_admin["is_active"] is True


def test_admin_invitation_reports_missing_smtp_and_resend_invalidates_old_link(admin_client, monkeypatch):
    client, test_session, _, _ = admin_client
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "")
    monkeypatch.setattr(settings, "SMTP_USERNAME", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")

    created = client.post(
        "/api/admin/administrators/invitations",
        json={"full_name": "New Admin", "email": "new-admin@example.com", "role": "admin"},
    )
    assert created.status_code == 201
    first = created.json()
    assert first["email_sent"] is False
    assert first["email_delivery_status"] == "not_configured"
    assert "SMTP is not configured" in first["email_delivery_error"]
    first_token = parse_qs(urlparse(first["activation_url"]).fragment)["token"][0]

    resent = client.post(f"/api/admin/administrators/invitations/{first['id']}/resend")
    assert resent.status_code == 200
    second = resent.json()
    second_token = parse_qs(urlparse(second["activation_url"]).fragment)["token"][0]
    assert second_token != first_token
    assert second["email_delivery_status"] == "not_configured"
    assert client.post(
        "/api/admin/administrators/activate",
        json={"token": first_token, "password": "StrongPass9!"},
    ).status_code == 400

    with test_session() as db:
        invitation = db.get(AdminInvitation, uuid.UUID(first["id"]))
        assert invitation.token_hash != first_token
        assert invitation.token_hash != second_token
        assert invitation.email_delivery_status == "not_configured"


def test_active_administrator_invitation_email_is_unique_in_api_and_database(admin_client):
    client, test_session, admin, now = admin_client
    payload = {
        "full_name": "Unique Invite",
        "email": "unique-invite@example.com",
        "role": "analyst",
    }

    created = client.post("/api/admin/administrators/invitations", json=payload)
    duplicate = client.post("/api/admin/administrators/invitations", json=payload)

    assert created.status_code == 201
    assert duplicate.status_code == 409

    with test_session() as db:
        active_invitations = db.scalars(
            select(AdminInvitation).where(
                AdminInvitation.email == payload["email"],
                AdminInvitation.accepted_at.is_(None),
                AdminInvitation.revoked_at.is_(None),
            )
        ).all()
        assert len(active_invitations) == 1

        db.add(
            AdminInvitation(
                full_name="Concurrent Invite",
                email=payload["email"].upper(),
                role="admin",
                token_hash="f" * 64,
                invited_by=admin.id,
                expires_at=now + timedelta(hours=48),
            )
        )
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


def test_admin_invitation_sends_email_and_records_delivery_status(admin_client, monkeypatch):
    client, _, _, _ = admin_client
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.test")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USERNAME", "mailer")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "configured")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "admin@vertexrecord.test")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)
    sent_messages = []

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            assert (host, port, timeout) == ("smtp.example.test", 587, 15)

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_value, traceback):
            return False

        def ehlo(self):
            return None

        def starttls(self):
            return None

        def login(self, username, password):
            assert (username, password) == ("mailer", "configured")

        def send_message(self, message):
            sent_messages.append(message)
            return {}

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    response = client.post(
        "/api/admin/administrators/invitations",
        json={"full_name": "Mail Recipient", "email": "recipient@example.com", "role": "analyst"},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["email_sent"] is True
    assert body["email_delivery_status"] == "sent"
    assert body["email_delivery_error"] is None
    assert len(sent_messages) == 1
    assert sent_messages[0]["To"] == "recipient@example.com"
    assert body["activation_url"] in sent_messages[0].get_content()
    invitation = client.get("/api/admin/administrators").json()["invitations"][0]
    assert invitation["status"] == "pending"
    assert invitation["email_delivery_status"] == "sent"
    assert invitation["email_sent_at"] is not None


def test_admin_invitation_records_smtp_failure_without_losing_activation_link(admin_client, monkeypatch):
    client, _, _, _ = admin_client
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.test")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "admin@vertexrecord.test")
    monkeypatch.setattr(settings, "SMTP_USERNAME", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", False)

    class FailingSMTP:
        def __init__(self, host, port, timeout):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_value, traceback):
            return False

        def ehlo(self):
            return None

        def send_message(self, message):
            raise smtplib.SMTPException("provider internal detail")

    monkeypatch.setattr(smtplib, "SMTP", FailingSMTP)
    response = client.post(
        "/api/admin/administrators/invitations",
        json={"full_name": "Mail Failure", "email": "failure@example.com", "role": "analyst"},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["activation_url"].startswith("http://localhost:5173/admin/activate#token=")
    assert body["email_sent"] is False
    assert body["email_delivery_status"] == "failed"
    assert "provider internal detail" not in body["email_delivery_error"]


def test_primary_admin_cannot_be_modified_and_recording_directory_is_filtered(admin_client):
    client, test_session, admin, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        db.add(
            Recording(
                user_id=user.id,
                title="Captured session",
                quality="1080p",
                width=1920,
                height=1080,
                duration_seconds=90,
                size_bytes=4096,
                mime_type="video/webm",
                file_name="session.webm",
                created_at=now,
            )
        )
        db.commit()

    primary_update = client.patch(
        f"/api/admin/administrators/{admin.id}",
        json={"is_active": False},
    )
    assert primary_update.status_code == 409

    response = client.get("/api/admin/recordings", params={"resolution": "1080p"})
    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["summary"]["storage_bytes"] == 4096
    assert response.json()["items"][0]["resolution"] == "1080p"


def test_non_primary_administrator_cannot_manage_administrator_accounts(admin_client):
    client, test_session, primary_admin, _ = admin_client
    with test_session() as db:
        other_admin = AdminUser(
            full_name="Operations Admin",
            email="operations@example.com",
            password_hash="not-used",
            role="admin",
            is_active=True,
        )
        db.add(other_admin)
        db.commit()
        db.refresh(other_admin)

    client.app.dependency_overrides[get_current_admin] = lambda: other_admin
    try:
        assert client.get("/api/admin/administrators").status_code == 403
        assert client.post(
            "/api/admin/administrators/invitations",
            json={"full_name": "Unauthorized Invite", "email": "unauthorized@example.com", "role": "analyst"},
        ).status_code == 403
        assert client.patch(
            f"/api/admin/administrators/{primary_admin.id}",
            json={"is_active": False},
        ).status_code == 403
    finally:
        client.app.dependency_overrides[get_current_admin] = lambda: primary_admin


def test_administrator_activity_endpoint_returns_only_audit_records(admin_client):
    client, test_session, admin, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        db.add_all(
            [
                ActivityLog(
                    user_id=user.id,
                    event_type="user_login",
                    description="User signed in",
                    severity="info",
                    created_at=now,
                ),
                AdminAuditLog(
                    admin_id=admin.id,
                    action="admin_settings_changed",
                    target_type="settings",
                    details="Changed retention policy",
                    created_at=now,
                ),
            ]
        )
        db.commit()

    response = client.get("/api/admin/admin-activity")
    assert response.status_code == 200
    assert [item["action"] for item in response.json()["items"]] == ["admin_settings_changed"]


def test_revenue_report_distinguishes_payment_amount_from_refund_amount(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        db.add_all(
            [
                Payment(
                    user_id=user.id,
                    amount_cents=2500,
                    currency="USD",
                    status="succeeded",
                    provider="gateway",
                    provider_ref="payment-success-1",
                    paid_at=now,
                    created_at=now,
                ),
                Payment(
                    user_id=user.id,
                    amount_cents=4000,
                    refunded_amount_cents=1500,
                    currency="USD",
                    status="refunded",
                    provider="gateway",
                    provider_ref="payment-refund-1",
                    paid_at=now,
                    created_at=now,
                ),
                Payment(
                    user_id=user.id,
                    amount_cents=800,
                    currency="USD",
                    status="failed",
                    provider="gateway",
                    provider_ref="payment-failed-1",
                    created_at=now,
                ),
                Payment(
                    user_id=user.id,
                    amount_cents=5000,
                    refunded_amount_cents=500,
                    currency="USD",
                    status="succeeded",
                    provider="gateway",
                    provider_ref="payment-partial-refund-1",
                    paid_at=now,
                    created_at=now,
                ),
            ]
        )
        db.commit()

    report = client.get("/api/admin/analytics/revenue", params={"range": "all"})
    assert report.status_code == 200
    refunded = next(item for item in report.json()["status_breakdown"] if item["status"] == "refunded")
    assert refunded["amount_cents"] == 4000
    assert refunded["refunded_amount_cents"] == 1500
    failed = next(item for item in report.json()["status_breakdown"] if item["status"] == "failed")
    assert failed["count"] == 1
    assert report.json()["summary"]["has_billing_data"] is True
    assert report.json()["summary"]["payment_record_count"] == 4
    assert report.json()["summary"]["revenue_this_month_cents"] == 7500
    assert report.json()["refunds"] == {"count": 2, "amount_cents": 2000}

    transactions = client.get("/api/admin/payments", params={"range": "all"}).json()["items"]
    refunded_payment = next(item for item in transactions if item["status"] == "refunded")
    assert refunded_payment["provider_ref"] == "payment-refund-1"
    assert refunded_payment["subscription_id"] is None


def test_recording_analytics_returns_only_summary_and_daily_trend(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        db.add(
            Recording(
                user_id=user.id,
                title="Analytics recording",
                quality="1080p",
                width=1920,
                height=1080,
                duration_seconds=90,
                size_bytes=4096,
                mime_type="video/webm",
                file_name="analytics.webm",
                created_at=now,
            )
        )
        db.commit()

    response = client.get("/api/admin/analytics/recordings", params={"range": "all"})

    assert response.status_code == 200
    report = response.json()
    assert report["total_recordings"] == 1
    assert report["avg_duration_seconds"] == 90
    assert report["total_storage_bytes"] == 4096
    assert report["daily_trend"] == [
        {
            "date": now.date().isoformat(),
            "recordings": 1,
            "duration_seconds": 90,
            "storage_bytes": 4096,
        }
    ]
    assert not {"top_users", "duration_distribution", "format_distribution", "free_vs_premium"} & report.keys()


def test_resolution_analytics_uses_recorded_dimensions_only(admin_client):
    client, test_session, _, now = admin_client
    dimensions = [(1280, 720), (1920, 1080), (2560, 1440), (3840, 2160), (1600, 900)]
    with test_session() as db:
        user = create_user(db, last_active=now)
        for index, (width, height) in enumerate(dimensions):
            db.add(
                Recording(
                    user_id=user.id,
                    title=f"Resolution {index}",
                    quality="1080p",
                    width=width,
                    height=height,
                    duration_seconds=60,
                    size_bytes=2048,
                    mime_type="video/webm",
                    file_name=f"resolution-{index}.webm",
                    created_at=now,
                )
            )
        db.commit()

    response = client.get("/api/admin/analytics/resolutions", params={"range": "all"})

    assert response.status_code == 200
    report = response.json()
    assert report["total_sessions"] == 5
    assert [item["resolution"] for item in report["actual_breakdown"]] == [
        "720p (1280x720)",
        "1080p (1920x1080)",
        "2K (2560x1440)",
        "4K (3840x2160)",
        "Other / Custom",
    ]
    assert all(item["sessions"] == 1 and item["percentage"] == 20 for item in report["actual_breakdown"])
    assert not {"selected_breakdown", "selected_vs_actual", "trend"} & report.keys()


def test_admin_management_fails_closed_when_primary_admin_is_misconfigured(admin_client):
    client, test_session, admin, _ = admin_client
    with test_session() as db:
        primary = db.get(AdminUser, admin.id)
        primary.role = "admin"
        db.commit()

    response = client.get("/api/admin/administrators")
    assert response.status_code == 503
    assert response.json()["detail"] == "Primary administrator is not configured correctly."


def test_notifications_are_persisted_per_admin_and_can_be_marked_read(admin_client):
    client, test_session, admin, now = admin_client
    with test_session() as db:
        other_admin = AdminUser(
            full_name="Second Administrator",
            email="second-admin@example.test",
            password_hash="not-used",
            role="admin",
            is_active=True,
        )
        db.add(other_admin)
        user = create_user(db, last_active=now)
        db.refresh(other_admin)
        user_id = str(user.id)
        other_admin_id = other_admin.id

    suspended = client.patch(
        f"/api/admin/users/{user_id}/status",
        json={"status": "suspended"},
    )
    assert suspended.status_code == 200

    response = client.get("/api/admin/notifications", params={"category": "user"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 1
    assert payload["unread_count"] == 1
    notification = payload["items"][0]
    assert notification["title"] == "User account status changed"
    assert notification["is_read"] is False
    assert notification["href"] == f"/admin/users/{user_id}"
    assert client.get(
        "/api/admin/notifications",
        params={"severity": "warning"},
    ).json()["total"] == 1
    assert client.get("/api/admin/notifications", params={"category": "unknown"}).status_code == 422

    marked = client.patch(f"/api/admin/notifications/{notification['id']}/read")
    assert marked.status_code == 200
    assert client.get("/api/admin/notifications/unread-count").json()["unread_count"] == 0
    assert client.get("/api/admin/notifications").json()["total"] == 1

    with test_session() as db:
        notifications = db.scalars(
            select(AdminNotification).order_by(AdminNotification.admin_id)
        ).all()
        current_notification = next(item for item in notifications if item.admin_id == admin.id)
        other_notification = next(item for item in notifications if item.admin_id == other_admin_id)
        assert current_notification.is_read is True
        assert current_notification.read_at is not None
        assert other_notification.is_read is False

    restored = client.patch(
        f"/api/admin/users/{user_id}/status",
        json={"status": "active"},
    )
    assert restored.status_code == 200
    marked_all = client.post("/api/admin/notifications/read-all")
    assert marked_all.status_code == 200
    assert marked_all.json()["updated"] == 1
    assert client.get("/api/admin/notifications", params={"unread_only": True}).json()["total"] == 0


def test_registration_creates_notification_from_persisted_user_event(admin_client):
    client, _, _, _ = admin_client

    response = client.post(
        "/api/auth/register",
        json={
            "full_name": "New Registered User",
            "email": "new-registered-user@example.com",
            "password": "StrongPass9!",
        },
    )

    assert response.status_code == 201
    notifications = client.get(
        "/api/admin/notifications",
        params={"category": "user"},
    ).json()["items"]
    assert len(notifications) == 1
    assert notifications[0]["title"] == "New user registration"
    assert "new-registered-user@example.com" in notifications[0]["message"]


def test_notification_endpoints_require_administrator_authentication(admin_client):
    client, _, _, _ = admin_client
    client.app.dependency_overrides.pop(get_current_admin)

    response = client.get("/api/admin/notifications")

    assert response.status_code == 401


def test_analyst_reads_own_notifications_without_administrator_details(admin_client):
    client, test_session, _, _ = admin_client
    with test_session() as db:
        analyst = AdminUser(
            full_name="Analyst",
            email="analyst@example.test",
            password_hash="not-used",
            role="analyst",
            is_active=True,
        )
        db.add(analyst)
        db.commit()
        db.refresh(analyst)
        db.add(
            AdminNotification(
                admin_id=analyst.id,
                title="Upscaler job failed",
                message="A video upscaling job failed.",
                category="recording",
                severity="warning",
                source_event="upscale-job-test",
                href="/admin/recordings",
            )
        )
        user = create_user(db, name="Notification User", email="notification-user@example.test")
        user_id = str(user.id)
        db.commit()

    assert client.patch(
        f"/api/admin/users/{user_id}/status",
        json={"status": "suspended"},
    ).status_code == 200
    invitation = client.post(
        "/api/admin/administrators/invitations",
        json={
            "full_name": "Invited Analyst",
            "email": "invited-analyst@example.com",
            "role": "analyst",
        },
    )
    assert invitation.status_code == 201
    client.app.dependency_overrides[get_current_admin] = lambda: analyst
    response = client.get("/api/admin/notifications")

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["category"] == "recording"
    assert client.get(
        "/api/admin/notifications",
        params={"category": "user"},
    ).json()["total"] == 0
    assert client.get(
        "/api/admin/notifications",
        params={"category": "administrator"},
    ).json()["total"] == 0


def test_dashboard_overview_reports_all_time_storage_and_activity_trends(admin_client):
    client, test_session, _, now = admin_client
    with test_session() as db:
        user = create_user(db, last_active=now)
        db.add(
            Recording(
                user_id=user.id,
                title="Stored recording",
                quality="1080p",
                width=1920,
                height=1080,
                duration_seconds=60,
                size_bytes=4096,
                mime_type="video/webm",
                file_name="stored.webm",
                created_at=now,
            )
        )
        db.commit()

    response = client.get("/api/admin/dashboard/overview", params={"range": "all"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["recordings"]["total_all_time"] == 1
    assert payload["recordings"]["total_storage_all_time_bytes"] == 4096
    assert payload["users"]["currently_active"] == 1
    assert payload["activity"]["daily_trend"] == [
        {"date": now.date().isoformat(), "registrations": 1, "recordings": 1}
    ]


def test_system_health_reports_storage_and_worker_monitoring_limits(admin_client, monkeypatch, tmp_path):
    client, test_session, _, now = admin_client
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "UPSCALER_WORKER_MODE", "inline")
    monkeypatch.setattr(settings, "CELERY_BROKER_URL", "")
    with test_session() as db:
        db.add(
            ApiErrorLog(
                method="GET",
                path="/api/admin/users?token=private",
                status_code=500,
                detail="private server exception",
                created_at=now,
            )
        )
        db.commit()

    response = client.get("/api/admin/system/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["api_status"] == "operational"
    assert payload["api_latency_ms"] >= 0
    assert payload["last_successful_at"]
    assert payload["database_status"] == "connected"
    assert payload["database_latency_ms"] >= 0
    assert payload["storage_status"] == "available"
    assert payload["disk_total_bytes"] > 0
    assert payload["worker"] is None
    assert len(payload["recent_errors"]) == 1
    error = payload["recent_errors"][0]
    assert {key: error[key] for key in ("type", "service", "severity", "description")} == {
        "type": "HTTP 500",
        "service": "Administration API",
        "severity": "critical",
        "description": "An unexpected server error was recorded.",
    }
    assert datetime.fromisoformat(error["created_at"]).replace(tzinfo=timezone.utc) == now
    assert "private" not in str(payload)
    assert "server exception" not in str(payload)
    assert payload["error_trends"] == [{"date": now.date().isoformat(), "errors": 1}]
    assert {service["name"] for service in payload["ai_services"]} == {
        "Gemini API",
        "Image upscaler",
        "Video upscaler",
    }
    assert all(
        service["status"] in {"configured_unverified", "not_configured", "unavailable"}
        for service in payload["ai_services"]
    )

    monkeypatch.setattr(settings, "UPSCALER_WORKER_MODE", "celery")
    monkeypatch.setattr(settings, "CELERY_BROKER_URL", "redis://configured.invalid:6379/0")
    configured_worker = client.get("/api/admin/system/health").json()["worker"]
    assert configured_worker["status"] == "configured_unverified"
    assert configured_worker["heartbeat_monitored"] is False
