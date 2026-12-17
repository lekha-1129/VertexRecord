"""FastAPI routes for AI Image & Video Upscaler."""
from __future__ import annotations

import json
import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..middleware.auth import verify_supabase_or_local_jwt
from ..models import Recording, UpscaleJob
from ..services.image_upscaler import inspect_image, is_avif_supported, is_realesrgan_available
from ..services.upscaler_storage import upscaler_storage
from ..services.upscaler_worker import enqueue_upscale_job
from ..services.video_upscaler import inspect_video, is_ffmpeg_available, is_video2x_available

router = APIRouter(prefix="/api/upscaler", tags=["upscaler"])

ACTIVE_STATUSES = {"queued", "uploading", "processing", "enhancing", "upscaling", "compressing"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp", ".tiff"}
VIDEO_EXTS = {".mp4", ".webm", ".mov", ".mkv", ".avi"}

PRESET_DEFAULTS = {
    "balanced": {
        "image": {"output_format": "webp", "compression_quality": 82, "enhancement_strength": 0.5, "noise_reduction": 0.25, "sharpening": 0.35},
        "video": {"output_format": "mp4", "video_codec": "h265", "crf": 24, "enhancement_strength": 0.5, "noise_reduction": 0.25, "sharpening": 0.35},
    },
    "high_quality": {
        "image": {"output_format": "png", "compression_quality": 94, "enhancement_strength": 0.65, "noise_reduction": 0.15, "sharpening": 0.45},
        "video": {"output_format": "mp4", "video_codec": "h265", "crf": 18, "enhancement_strength": 0.65, "noise_reduction": 0.15, "sharpening": 0.45},
    },
    "max_compression": {
        "image": {"output_format": "webp", "compression_quality": 68, "enhancement_strength": 0.4, "noise_reduction": 0.35, "sharpening": 0.3},
        "video": {"output_format": "mp4", "video_codec": "av1", "crf": 30, "enhancement_strength": 0.4, "noise_reduction": 0.35, "sharpening": 0.3},
    },
}


def _serialize_job(job: UpscaleJob) -> dict:
    size_diff_pct = None
    if job.source_size_bytes and job.output_size_bytes:
        size_diff_pct = round(((job.output_size_bytes - job.source_size_bytes) / job.source_size_bytes) * 100, 1)
    return {
        "id": str(job.id),
        "media_type": job.media_type,
        "source_type": job.source_type,
        "source_recording_id": str(job.source_recording_id) if job.source_recording_id else None,
        "saved_recording_id": str(job.saved_recording_id) if job.saved_recording_id else None,
        "source_filename": job.source_filename,
        "output_filename": job.output_filename,
        "status": job.status,
        "progress": job.progress,
        "stage_message": job.stage_message,
        "error_message": job.error_message,
        "source_width": job.source_width,
        "source_height": job.source_height,
        "source_size_bytes": job.source_size_bytes,
        "source_duration_sec": job.source_duration_sec,
        "source_fps": job.source_fps,
        "source_format": job.source_format,
        "output_width": job.output_width,
        "output_height": job.output_height,
        "output_size_bytes": job.output_size_bytes,
        "output_format": job.output_format,
        "size_diff_percent": size_diff_pct,
        "preset": job.preset,
        "settings": json.loads(job.settings_json or "{}"),
        "warnings": json.loads(job.warnings_json or "[]"),
        "processing_duration_sec": job.processing_duration_sec,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "completed_at": job.completed_at.isoformat() if job.completed_at else None,
    }


@router.get("/capabilities")
def get_capabilities(_user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt)):
    return {
        "avif_supported": is_avif_supported(),
        "ffmpeg_available": is_ffmpeg_available(),
        "realesrgan_available": is_realesrgan_available(),
        "video2x_available": is_video2x_available(),
        "gpu_enabled": settings.UPSCALER_GPU_ENABLED,
        "worker_mode": settings.UPSCALER_WORKER_MODE,
        "storage_backend": settings.UPSCALER_STORAGE_BACKEND,
        "limits": {
            "max_image_mb": settings.UPSCALER_MAX_IMAGE_MB,
            "max_video_mb": settings.UPSCALER_MAX_VIDEO_MB,
            "max_video_duration_sec": settings.UPSCALER_MAX_VIDEO_DURATION_SEC,
            "max_concurrent_jobs": settings.UPSCALER_MAX_CONCURRENT_JOBS_PER_USER,
        },
    }


@router.get("/jobs")
def list_jobs(
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    jobs = (
        db.query(UpscaleJob)
        .filter(UpscaleJob.user_id == user_id)
        .order_by(UpscaleJob.created_at.desc())
        .limit(30)
        .all()
    )
    return {"jobs": [_serialize_job(j) for j in jobs]}


@router.get("/jobs/{job_id}")
def get_job(
    job_id: uuid.UUID,
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    job = db.query(UpscaleJob).filter(UpscaleJob.id == job_id, UpscaleJob.user_id == user_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Upscale job not found.")
    return _serialize_job(job)


@router.post("/jobs")
async def create_job(
    media_type: str = Form(...),
    preset: str = Form("balanced"),
    scale_mode: str = Form("2x"),
    custom_width: int | None = Form(None),
    custom_height: int | None = Form(None),
    preserve_aspect: bool = Form(True),
    target_resolution: str = Form("1080p"),
    output_format: str | None = Form(None),
    video_codec: str | None = Form(None),
    enhancement_strength: float | None = Form(None),
    noise_reduction: float | None = Form(None),
    sharpening: float | None = Form(None),
    face_enhancement: bool = Form(False),
    compression_quality: int | None = Form(None),
    crf: int | None = Form(None),
    target_size_mb: float | None = Form(None),
    source_recording_id: str | None = Form(None),
    file: UploadFile | None = File(None),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    mtype = media_type.lower().strip()
    if mtype not in ("image", "video"):
        raise HTTPException(status_code=400, detail="media_type must be 'image' or 'video'.")

    if idempotency_key:
        existing = (
            db.query(UpscaleJob)
            .filter(UpscaleJob.user_id == user_id, UpscaleJob.idempotency_key == idempotency_key)
            .first()
        )
        if existing:
            return _serialize_job(existing)

    active_count = (
        db.query(UpscaleJob)
        .filter(UpscaleJob.user_id == user_id, UpscaleJob.status.in_(ACTIVE_STATUSES))
        .count()
    )
    if active_count >= settings.UPSCALER_MAX_CONCURRENT_JOBS_PER_USER:
        raise HTTPException(
            status_code=429,
            detail=f"Concurrency limit reached ({settings.UPSCALER_MAX_CONCURRENT_JOBS_PER_USER} active jobs max).",
        )

    if not file and not source_recording_id:
        raise HTTPException(status_code=400, detail="Provide either a file upload or source_recording_id.")

    job_id = uuid.uuid4()
    preset_cfg = dict(PRESET_DEFAULTS.get(preset, PRESET_DEFAULTS["balanced"])[mtype])
    if output_format:
        preset_cfg["output_format"] = output_format
    if video_codec:
        preset_cfg["video_codec"] = video_codec
    if enhancement_strength is not None:
        preset_cfg["enhancement_strength"] = enhancement_strength
    if noise_reduction is not None:
        preset_cfg["noise_reduction"] = noise_reduction
    if sharpening is not None:
        preset_cfg["sharpening"] = sharpening
    if compression_quality is not None:
        preset_cfg["compression_quality"] = compression_quality
    if crf is not None:
        preset_cfg["crf"] = crf
    preset_cfg.update(
        {
            "scale_mode": scale_mode,
            "custom_width": custom_width,
            "custom_height": custom_height,
            "preserve_aspect": preserve_aspect,
            "target_resolution": target_resolution,
            "face_enhancement": face_enhancement,
            "target_size_mb": target_size_mb,
        }
    )

    with upscaler_storage.temp_workspace(str(job_id)) as tmp_dir:
        src_rec_uuid = None
        source_type = "upload"
        if source_recording_id:
            source_type = "library"
            src_rec_uuid = uuid.UUID(source_recording_id)
            rec = db.query(Recording).filter(Recording.id == src_rec_uuid, Recording.user_id == user_id).first()
            if not rec:
                raise HTTPException(status_code=404, detail="Selected media recording not found.")
            rec_path = Path(settings.UPLOAD_DIR) / rec.filename
            if not rec_path.exists():
                raise HTTPException(status_code=404, detail="Source media file not found on server.")
            source_filename = rec.title or rec.filename
            local_src = tmp_dir / rec_path.name
            shutil.copy2(rec_path, local_src)
        else:
            assert file is not None
            source_filename = file.filename or f"upload.{'png' if mtype == 'image' else 'mp4'}"
            ext = Path(source_filename).suffix.lower()
            allowed = IMAGE_EXTS if mtype == "image" else VIDEO_EXTS
            if ext not in allowed:
                raise HTTPException(status_code=400, detail=f"Unsupported {mtype} file extension: {ext or 'none'}")
            local_src = tmp_dir / Path(source_filename).name
            content = await file.read()
            max_bytes = (settings.UPSCALER_MAX_IMAGE_MB if mtype == "image" else settings.UPSCALER_MAX_VIDEO_MB) * 1024 * 1024
            if len(content) > max_bytes:
                raise HTTPException(status_code=413, detail=f"File exceeds maximum allowed size.")
            local_src.write_bytes(content)

        # Inspect source metadata
        if mtype == "image":
            try:
                meta = inspect_image(local_src)
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}")
            src_w, src_h, src_size = meta.width, meta.height, meta.size_bytes
            src_dur, src_fps, src_fmt = None, None, meta.format
        else:
            try:
                meta = inspect_video(local_src)
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"Invalid video file: {exc}")
            if meta.duration_sec > settings.UPSCALER_MAX_VIDEO_DURATION_SEC:
                raise HTTPException(
                    status_code=400,
                    detail=f"Video duration ({meta.duration_sec:.1f}s) exceeds limit ({settings.UPSCALER_MAX_VIDEO_DURATION_SEC}s).",
                )
            src_w, src_h, src_size = meta.width, meta.height, meta.size_bytes
            src_dur, src_fps, src_fmt = meta.duration_sec, meta.fps, meta.video_codec

        src_key = upscaler_storage.build_key(str(user_id), str(job_id), "source", local_src.name)
        upscaler_storage.upload_file(local_src, src_key)

    job = UpscaleJob(
        id=job_id,
        user_id=user_id,
        idempotency_key=idempotency_key,
        media_type=mtype,
        source_type=source_type,
        source_recording_id=src_rec_uuid,
        source_filename=source_filename,
        source_storage_key=src_key,
        status="queued",
        progress=5,
        stage_message="Queued for processing",
        source_width=src_w,
        source_height=src_h,
        source_size_bytes=src_size,
        source_duration_sec=src_dur,
        source_fps=src_fps,
        source_format=src_fmt,
        preset=preset,
        settings_json=json.dumps(preset_cfg),
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    enqueue_upscale_job(str(job.id))
    return _serialize_job(job)


@router.post("/jobs/{job_id}/cancel")
def cancel_job(
    job_id: uuid.UUID,
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    job = db.query(UpscaleJob).filter(UpscaleJob.id == job_id, UpscaleJob.user_id == user_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Upscale job not found.")
    if job.status in ("completed", "failed", "cancelled"):
        return _serialize_job(job)
    job.status = "cancelled"
    job.stage_message = "Cancelled by user"
    db.commit()
    db.refresh(job)
    return _serialize_job(job)


def _serve_storage_file(storage_key: str, filename: str, media_type: str):
    if upscaler_storage.backend == "local":
        path = upscaler_storage.local_root / storage_key
        if not path.exists():
            raise HTTPException(status_code=404, detail="File not found.")
        return FileResponse(path, filename=filename, media_type=media_type)
    # For remote object storage, download to temp and stream
    tmp_dir = Path(settings.UPLOAD_DIR) / "upscaler_tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    dest = tmp_dir / f"{uuid.uuid4()}_{filename}"
    upscaler_storage.download_file(storage_key, dest)
    return FileResponse(dest, filename=filename, media_type=media_type)


@router.get("/jobs/{job_id}/source")
def download_source(
    job_id: uuid.UUID,
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    job = db.query(UpscaleJob).filter(UpscaleJob.id == job_id, UpscaleJob.user_id == user_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Upscale job not found.")
    return _serve_storage_file(job.source_storage_key, job.source_filename, f"{job.media_type}/{job.source_format or 'octet-stream'}")


@router.get("/jobs/{job_id}/output")
def download_output(
    job_id: uuid.UUID,
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    job = db.query(UpscaleJob).filter(UpscaleJob.id == job_id, UpscaleJob.user_id == user_id).first()
    if not job or job.status != "completed" or not job.output_storage_key:
        raise HTTPException(status_code=404, detail="Enhanced output not available.")
    return _serve_storage_file(job.output_storage_key, job.output_filename or "upscaled", f"{job.media_type}/{job.output_format or 'octet-stream'}")


@router.post("/jobs/{job_id}/save-to-library")
def save_to_library(
    job_id: uuid.UUID,
    user_id: uuid.UUID = Depends(verify_supabase_or_local_jwt),
    db: Session = Depends(get_db),
):
    job = db.query(UpscaleJob).filter(UpscaleJob.id == job_id, UpscaleJob.user_id == user_id).first()
    if not job or job.status != "completed" or not job.output_storage_key:
        raise HTTPException(status_code=400, detail="Only completed jobs can be saved to Media Library.")
    if job.saved_recording_id:
        return {"recording_id": str(job.saved_recording_id), "already_saved": True}

    upload_dir = Path(settings.UPLOAD_DIR)
    upload_dir.mkdir(parents=True, exist_ok=True)
    lib_filename = f"upscaled_{job.id}_{job.output_filename or 'media'}"
    dest_path = upload_dir / lib_filename
    upscaler_storage.download_file(job.output_storage_key, dest_path)

    rec = Recording(
        user_id=user_id,
        title=f"{Path(job.source_filename).stem} (Upscaled)",
        filename=lib_filename,
        size_bytes=job.output_size_bytes,
        duration_sec=int(round(job.source_duration_sec or 0)),
        selected_quality=f"{job.output_height}p" if job.output_height else "upscaled",
        selected_width=job.output_width,
        selected_height=job.output_height,
        fps=int(round(job.source_fps or 30)),
        format=job.output_format or "mp4",
    )
    db.add(rec)
    db.flush()
    job.saved_recording_id = rec.id
    db.commit()
    return {"recording_id": str(rec.id), "already_saved": False}
