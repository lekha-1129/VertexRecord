import logging
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..config import settings
from ..models import AdminUser
from ..security import hash_password

logger = logging.getLogger("vertexrecord.admin")


def seed_initial_admin(db: Session) -> AdminUser | None:
    """Create the initial admin account from environment variables if configured and not yet present."""
    email = (settings.INITIAL_ADMIN_EMAIL or "").strip().lower()
    password = settings.INITIAL_ADMIN_PASSWORD or ""
    name = (settings.INITIAL_ADMIN_NAME or "Platform Administrator").strip()

    if not email or not password:
        return None

    existing = db.scalar(select(AdminUser).where(AdminUser.email == email))
    if existing:
        return existing

    admin = AdminUser(
        full_name=name[:80],
        email=email,
        password_hash=hash_password(password),
        role="super_admin",
        is_active=True,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    logger.info("Seeded initial admin account: %s", email)
    return admin
