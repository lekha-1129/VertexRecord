import uuid
from sqlalchemy.orm import Session
from ..models import Recording


def list_user_recordings(db: Session, user_id: uuid.UUID) -> list[Recording]:
    """Return all recordings belonging to the authenticated user, newest first."""
    return (
        db.query(Recording)
        .filter(Recording.user_id == user_id)
        .order_by(Recording.created_at.desc())
        .all()
    )


def get_user_recording(db: Session, recording_id: uuid.UUID, user_id: uuid.UUID) -> Recording | None:
    """Fetch a single recording scoped to the owning user."""
    return (
        db.query(Recording)
        .filter(Recording.id == recording_id, Recording.user_id == user_id)
        .first()
    )


def delete_user_recording(db: Session, recording: Recording) -> None:
    """Delete a recording metadata record."""
    db.delete(recording)
    db.commit()
