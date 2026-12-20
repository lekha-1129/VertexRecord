import uuid
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..config import settings
from ..database import get_db
from ..models import ActivityLog, Recording, User
from ..schemas import RecordingOut, RecordingRenameIn
from ..security import get_current_user

router = APIRouter(prefix="/api/recordings", tags=["recordings"])
QUALITIES = {"144p", "240p", "480p", "720p", "1080p", "2k", "4k"}
UPLOAD_DIR = Path(settings.UPLOAD_DIR)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
CHUNK = 1024 * 1024


def detect_type(head: bytes) -> str | None:
    if head[:4] == b"\x1a\x45\xdf\xa3":
        return "video/webm"
    if head[4:8] == b"ftyp":
        return "video/mp4"
    return None


def owned(db: Session, rec_id: uuid.UUID, user: User) -> Recording:
    rec = db.scalar(select(Recording).where(Recording.id == rec_id, Recording.user_id == user.id))
    if not rec:
        raise HTTPException(404, "Recording not found")
    return rec


@router.post("", response_model=RecordingOut, status_code=201)
async def upload(
    title: str = Form(...),
    quality: str = Form(...),
    duration: int = Form(...),
    width: int = Form(0),
    height: int = Form(0),
    selected_quality: str | None = Form(None),
    selected_width: int = Form(0),
    selected_height: int = Form(0),
    fps: int = Form(30),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    title = " ".join(title.split())
    if not 1 <= len(title) <= 100:
        raise HTTPException(422, "Title must be 1 to 100 characters")
    if quality.lower() not in QUALITIES:
        raise HTTPException(422, "Invalid quality value")
    if not 1 <= duration <= 6 * 3600:
        raise HTTPException(422, "Invalid duration")
    if not (file.content_type or "").startswith(("video/webm", "video/mp4")):
        raise HTTPException(415, "Only WebM or MP4 video is accepted")

    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    first = await file.read(CHUNK)
    mime = detect_type(first)
    if not mime:
        raise HTTPException(415, "File content is not a valid video")

    name = f"{uuid.uuid4().hex}.{'webm' if mime == 'video/webm' else 'mp4'}"
    path = UPLOAD_DIR / name
    size, chunk = 0, first
    try:
        with open(path, "wb") as out:
            while chunk:
                size += len(chunk)
                if size > max_bytes:
                    raise HTTPException(413, f"File exceeds the {settings.MAX_UPLOAD_MB} MB limit")
                out.write(chunk)
                chunk = await file.read(CHUNK)
        fmt = "mp4" if mime == "video/mp4" else "webm"
        rec = Recording(
            user_id=user.id,
            title=title,
            quality=quality.lower(),
            selected_quality=(selected_quality or quality).lower(),
            selected_width=max(0, min(selected_width, 8192)),
            selected_height=max(0, min(selected_height, 8192)),
            width=max(0, min(width, 8192)),
            height=max(0, min(height, 8192)),
            fps=max(1, min(fps, 240)),
            format=fmt,
            duration_seconds=duration,
            size_bytes=size,
            mime_type=mime,
            file_name=name,
        )
        db.add(rec)
        user.last_active_at = datetime.now(timezone.utc)
        db.add(
            ActivityLog(
                user_id=user.id,
                event_type="recording_created",
                description=f"Recording created: '{title}' ({width}x{height}, {duration}s)",
                severity="info",
            )
        )
        db.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return rec


@router.get("", response_model=list[RecordingOut])
def list_recordings(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = select(Recording).where(Recording.user_id == user.id).order_by(Recording.created_at.desc())
    return db.scalars(q).all()


@router.get("/{rec_id}/file")
def get_file(rec_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rec = owned(db, rec_id, user)
    path = UPLOAD_DIR / rec.file_name
    if not path.exists():
        raise HTTPException(410, "The video file is no longer available")
    db.add(
        ActivityLog(
            user_id=user.id,
            event_type="recording_downloaded",
            description=f"Recording downloaded: '{rec.title}'",
            severity="info",
        )
    )
    db.commit()
    return FileResponse(path, media_type=rec.mime_type)


@router.patch("/{rec_id}", response_model=RecordingOut)
def rename_recording(
    rec_id: uuid.UUID,
    payload: RecordingRenameIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    rec = owned(db, rec_id, user)
    old_title = rec.title
    rec.title = payload.title
    db.add(
        ActivityLog(
            user_id=user.id,
            event_type="recording_renamed",
            description=f"Recording renamed from '{old_title}' to '{payload.title}'",
            severity="info",
        )
    )
    db.commit()
    db.refresh(rec)
    return rec


@router.delete("/{rec_id}", status_code=204)
def delete(rec_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rec = owned(db, rec_id, user)
    (UPLOAD_DIR / rec.file_name).unlink(missing_ok=True)
    db.add(
        ActivityLog(
            user_id=user.id,
            event_type="recording_deleted",
            description=f"Recording deleted: '{rec.title}'",
            severity="warning",
        )
    )
    db.delete(rec)
    db.commit()
