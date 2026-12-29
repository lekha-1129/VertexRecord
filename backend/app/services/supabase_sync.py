"""Sync live Supabase Auth users, profiles, and recordings into the Admin database."""

from __future__ import annotations

import logging
import time
import uuid
from datetime import datetime, timezone

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Recording, User

logger = logging.getLogger("vertexrecord.supabase_sync")

_LAST_SYNC_AT = 0.0
_SYNC_TTL_SECONDS = 20.0


def _parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _supabase_headers() -> tuple[str, dict[str, str]] | None:
    url = (settings.SUPABASE_URL or "").strip().rstrip("/")
    key = (settings.SUPABASE_SERVICE_ROLE_KEY or "").strip()
    if not url or not key:
        return None
    return url, {"apikey": key, "Authorization": f"Bearer {key}"}


def sync_from_supabase(db: Session, *, force: bool = False) -> dict[str, int]:
    """Pull live users and recordings from Supabase REST/Admin APIs into local DB."""
    global _LAST_SYNC_AT
    now_ts = time.monotonic()
    if not force and (now_ts - _LAST_SYNC_AT) < _SYNC_TTL_SECONDS:
        return {"users": 0, "recordings": 0}

    conn = _supabase_headers()
    if not conn:
        return {"users": 0, "recordings": 0}
    base_url, headers = conn

    users_synced = 0
    recs_synced = 0

    try:
        with httpx.Client(timeout=10.0) as client:
            # 1. Fetch profiles for fallback full_name
            profiles_map: dict[str, str] = {}
            prof_res = client.get(f"{base_url}/rest/v1/profiles?select=id,full_name", headers=headers)
            if prof_res.status_code == 200:
                for p in prof_res.json():
                    if p.get("id") and p.get("full_name"):
                        profiles_map[str(p["id"])] = str(p["full_name"])

            # 2. Fetch Supabase Auth users (paginated)
            page = 1
            while True:
                auth_res = client.get(
                    f"{base_url}/auth/v1/admin/users?page={page}&per_page=100",
                    headers=headers,
                )
                if auth_res.status_code != 200:
                    logger.warning("Supabase auth/admin/users returned %s", auth_res.status_code)
                    break
                payload = auth_res.json()
                supa_users = payload.get("users") or []
                if not supa_users:
                    break

                for su in supa_users:
                    raw_id = su.get("id")
                    email = (su.get("email") or "").strip().lower()
                    if not raw_id or not email:
                        continue
                    try:
                        uid = uuid.UUID(str(raw_id))
                    except ValueError:
                        continue

                    meta = su.get("user_metadata") or {}
                    full_name = (
                        profiles_map.get(str(uid))
                        or meta.get("full_name")
                        or meta.get("name")
                        or email.split("@")[0]
                    )[:50]
                    created_at = _parse_dt(su.get("created_at")) or datetime.now(timezone.utc)
                    last_sign_in = _parse_dt(su.get("last_sign_in_at"))
                    banned_until = _parse_dt(su.get("banned_until"))
                    is_banned = bool(banned_until and banned_until > datetime.now(timezone.utc))

                    existing = db.get(User, uid) or db.scalar(select(User).where(User.email == email))
                    if existing:
                        existing.full_name = full_name
                        existing.status = "suspended" if is_banned else "active"
                        if last_sign_in and (not existing.last_login_at or last_sign_in > existing.last_login_at):
                            existing.last_login_at = last_sign_in
                            existing.last_active_at = last_sign_in
                            existing.login_count = max(existing.login_count or 0, 1)
                    else:
                        db.add(
                            User(
                                id=uid,
                                full_name=full_name,
                                email=email,
                                password_hash="supabase-managed",
                                status="suspended" if is_banned else "active",
                                last_login_at=last_sign_in,
                                last_active_at=last_sign_in,
                                login_count=1 if last_sign_in else 0,
                                created_at=created_at,
                            )
                        )
                    users_synced += 1

                if len(supa_users) < 100:
                    break
                page += 1

            db.flush()

            # 3. Fetch Supabase recordings
            rec_res = client.get(
                f"{base_url}/rest/v1/recordings?select=id,user_id,title,quality,selected_quality,selected_width,selected_height,width,height,fps,format,duration_seconds,size_bytes,mime_type,file_name,created_at&order=created_at.desc&limit=500",
                headers=headers,
            )
            if rec_res.status_code == 200:
                for sr in rec_res.json():
                    try:
                        rid = uuid.UUID(str(sr["id"]))
                        uid = uuid.UUID(str(sr["user_id"]))
                    except (KeyError, ValueError, TypeError):
                        continue
                    if not db.get(User, uid):
                        continue

                    created_at = _parse_dt(sr.get("created_at")) or datetime.now(timezone.utc)
                    existing_rec = db.get(Recording, rid)
                    if existing_rec:
                        existing_rec.title = str(sr.get("title") or "Untitled")[:100]
                        existing_rec.quality = str(sr.get("quality") or "720p")[:10]
                        existing_rec.selected_quality = sr.get("selected_quality")
                        existing_rec.selected_width = int(sr.get("selected_width") or 0)
                        existing_rec.selected_height = int(sr.get("selected_height") or 0)
                        existing_rec.width = int(sr.get("width") or 0)
                        existing_rec.height = int(sr.get("height") or 0)
                        existing_rec.fps = int(sr.get("fps") or 30)
                        existing_rec.format = str(sr.get("format") or "webm")[:20]
                        existing_rec.duration_seconds = int(sr.get("duration_seconds") or 0)
                        existing_rec.size_bytes = int(sr.get("size_bytes") or 0)
                    else:
                        db.add(
                            Recording(
                                id=rid,
                                user_id=uid,
                                title=str(sr.get("title") or "Untitled")[:100],
                                quality=str(sr.get("quality") or "720p")[:10],
                                selected_quality=sr.get("selected_quality"),
                                selected_width=int(sr.get("selected_width") or 0),
                                selected_height=int(sr.get("selected_height") or 0),
                                width=int(sr.get("width") or 0),
                                height=int(sr.get("height") or 0),
                                fps=int(sr.get("fps") or 30),
                                format=str(sr.get("format") or "webm")[:20],
                                duration_seconds=int(sr.get("duration_seconds") or 0),
                                size_bytes=int(sr.get("size_bytes") or 0),
                                mime_type=str(sr.get("mime_type") or "video/webm")[:50],
                                file_name=str(sr.get("file_name") or "recording.webm")[:80],
                                created_at=created_at,
                            )
                        )
                    recs_synced += 1

        db.commit()
        _LAST_SYNC_AT = time.monotonic()
        logger.info("Synced from Supabase: %d users, %d recordings", users_synced, recs_synced)
    except Exception as exc:
        db.rollback()
        logger.warning("Supabase sync skipped (%s)", exc)

    return {"users": users_synced, "recordings": recs_synced}


def set_supabase_user_ban(user_id: uuid.UUID | str, suspend: bool) -> bool:
    """Ban or unban a user in Supabase Auth when restricted from the Admin Panel."""
    conn = _supabase_headers()
    if not conn:
        return False
    base_url, headers = conn
    try:
        with httpx.Client(timeout=8.0) as client:
            res = client.put(
                f"{base_url}/auth/v1/admin/users/{user_id}",
                headers=headers,
                json={"ban_duration": "876000h" if suspend else "none"},
            )
            return res.status_code == 200
    except Exception as exc:
        logger.warning("Failed to update Supabase ban for %s: %s", user_id, exc)
        return False
