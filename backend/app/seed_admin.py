"""CLI utility to create or update an administrator account.

Usage:
    python -m app.seed_admin --email admin@vertexrecord.io --password "StrongPassword!1" --name "Admin User"
Or set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD in backend/.env and run:
    python -m app.seed_admin
"""
import argparse
import getpass
import os
from sqlalchemy import select
from .database import SessionLocal, ensure_schema
from .config import settings
from .models import AdminUser
from .schemas import check_password
from .security import hash_password


def main() -> None:
    parser = argparse.ArgumentParser(description="Create an initial VertexRecord administrator account.")
    parser.add_argument("--email", default=os.getenv("INITIAL_ADMIN_EMAIL", ""))
    parser.add_argument("--password", default=os.getenv("INITIAL_ADMIN_PASSWORD", ""))
    parser.add_argument("--name", default=os.getenv("INITIAL_ADMIN_NAME", "Platform Administrator"))
    parser.add_argument("--role", default="super_admin", choices=["super_admin", "admin", "analyst"])
    args = parser.parse_args()

    email = (args.email or input("Admin email: ")).strip().lower()
    if not email or "@" not in email:
        raise SystemExit("Valid admin email is required.")
    if email == settings.INITIAL_ADMIN_EMAIL.strip().lower() and args.role != "super_admin":
        raise SystemExit("The configured primary administrator must remain a Super Admin.")

    password = args.password or getpass.getpass("Admin password (8-64 chars, upper/lower/digit/special): ")
    check_password(password)

    ensure_schema()
    with SessionLocal() as db:
        existing = db.scalar(select(AdminUser).where(AdminUser.email == email))
        if existing:
            existing.full_name = args.name[:80]
            existing.password_hash = hash_password(password)
            existing.role = args.role
            existing.is_active = True
            db.commit()
            print(f"Updated existing admin account: {email} ({args.role})")
            return

        admin = AdminUser(
            full_name=args.name[:80],
            email=email,
            password_hash=hash_password(password),
            role=args.role,
            is_active=True,
        )
        db.add(admin)
        db.commit()
        print(f"Created admin account: {email} ({args.role})")


if __name__ == "__main__":
    main()
