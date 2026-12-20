from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AdminNotification, AdminUser


def notify_admins(
    db: Session,
    *,
    title: str,
    message: str,
    category: str,
    severity: str,
    source_event: str,
    recipient_roles: set[str] | None = None,
    related_entity_id: str | None = None,
    href: str | None = None,
) -> int:
    admins_query = select(AdminUser.id).where(AdminUser.is_active.is_(True))
    if recipient_roles:
        admins_query = admins_query.where(AdminUser.role.in_(recipient_roles))
    admin_ids = db.scalars(admins_query).all()
    if not admin_ids:
        return 0

    existing_admin_ids = set(
        db.scalars(
            select(AdminNotification.admin_id).where(
                AdminNotification.source_event == source_event
            )
        ).all()
    )
    created = 0
    for admin_id in admin_ids:
        if admin_id in existing_admin_ids:
            continue
        db.add(
            AdminNotification(
                admin_id=admin_id,
                title=title[:120],
                message=message,
                category=category[:32],
                severity=severity[:20],
                source_event=source_event[:180],
                related_entity_id=related_entity_id[:80] if related_entity_id else None,
                href=href[:255] if href else None,
            )
        )
        created += 1
    return created
