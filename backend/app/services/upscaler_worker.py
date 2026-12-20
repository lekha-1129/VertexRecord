"""Background job worker for AI Image & Video Upscaler (inline thread or Celery)."""
from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from ..config import settings
from ..database import SessionLocal
from ..models import UpscaleJob
from .admin_notifications import notify_admins
from .image_upscaler import process_image_upscale
from .upscaler_storage import upscaler_storage
from .video_upscaler import process_video_upscale

logger = logging.getLogger(__name__)

# Optional Celery app for distributed GPU worker deployment
celery_app = None
if settings.CELERY_BROKER_URL:
    try:
        from celery import Celery  # type: ignore

        celery_app = Celery(
            "vertex_upscaler",
            broker=settings.CELERY_BROKER_URL,
            backend=settings.CELERY_RESULT_BACKEND or settings.CELERY_BROKER_URL,
        )

        @celery_app.task(name="upscaler.process_job", bind=True, max_retries=2)
        def process_upscale_task(self, job_id: str) -> None:  # pragma: no cover
            try:
                run_upscale_job(job_id)
            except Exception as exc:
                raise self.retry(exc=exc, countdown=5)

    except ImportError:
        logger.warning("CELERY_BROKER_URL is set but celery is not installed; falling back to inline worker.")
        celery_app = None


def enqueue_upscale_job(job_id: str) -> None:
    if settings.UPSCALER_WORKER_MODE == "celery" and celery_app is not None:
        celery_app.send_task("upscaler.process_job", args=[job_id])
        return
    t = threading.Thread(target=run_upscale_job, args=(job_id,), daemon=True, name=f"upscale-{job_id[:8]}")
    t.start()


def _update_job(job_id: str, **fields) -> None:
    with SessionLocal() as db:
        job = db.get(UpscaleJob, uuid.UUID(job_id))
        if not job:
            return
        if job.status == "cancelled":
            return
        previous_status = job.status
        for k, v in fields.items():
            setattr(job, k, v)
        job.updated_at = datetime.now(timezone.utc)
        if fields.get("status") == "failed" and previous_status != "failed":
            notify_admins(
                db,
                title="Upscaler job failed",
                message=f"A {job.media_type} upscaling job failed. Review System Activity for service status.",
                category="recording",
                severity="warning",
                source_event=f"upscale-job-failed:{job.id}",
                related_entity_id=str(job.id),
                href="/admin/recordings",
            )
        db.commit()


def run_upscale_job(job_id: str) -> None:
    start_ts = time.monotonic()
    with SessionLocal() as db:
        job = db.get(UpscaleJob, uuid.UUID(job_id))
        if not job or job.status == "cancelled":
            return
        media_type = job.media_type
        user_id = str(job.user_id)
        source_key = job.source_storage_key
        source_filename = job.source_filename
        cfg = json.loads(job.settings_json or "{}")

    try:
        _update_job(job_id, status="processing", progress=10, stage_message="Preparing workspace...")

        with upscaler_storage.temp_workspace(job_id) as tmp_dir:
            src_path = tmp_dir / f"source_{Path(source_filename).name}"
            upscaler_storage.download_file(source_key, src_path)

            def progress_cb(status: str, pct: int, msg: str) -> None:
                _update_job(job_id, status=status, progress=pct, stage_message=msg)

            out_ext = (cfg.get("output_format") or ("webp" if media_type == "image" else "mp4")).lower()
            out_filename = f"{Path(source_filename).stem}_upscaled.{out_ext}"
            out_path = tmp_dir / out_filename

            if media_type == "image":
                out_meta, warnings = process_image_upscale(
                    src_path,
                    out_path,
                    scale_mode=cfg.get("scale_mode", "2x"),
                    custom_width=cfg.get("custom_width"),
                    custom_height=cfg.get("custom_height"),
                    preserve_aspect=cfg.get("preserve_aspect", True),
                    output_format=out_ext,
                    enhancement_strength=float(cfg.get("enhancement_strength", 0.5)),
                    noise_reduction=float(cfg.get("noise_reduction", 0.25)),
                    sharpening=float(cfg.get("sharpening", 0.35)),
                    face_enhancement=bool(cfg.get("face_enhancement", False)),
                    compression_quality=int(cfg.get("compression_quality", 82)),
                    progress_cb=progress_cb,
                )
                out_w, out_h, out_size = out_meta.width, out_meta.height, out_meta.size_bytes
                actual_fmt = out_meta.format
            else:
                out_meta, warnings = process_video_upscale(
                    src_path,
                    out_path,
                    target_resolution=cfg.get("target_resolution", "1080p"),
                    output_format=out_ext,
                    video_codec=cfg.get("video_codec", "h265"),
                    enhancement_strength=float(cfg.get("enhancement_strength", 0.5)),
                    noise_reduction=float(cfg.get("noise_reduction", 0.25)),
                    sharpening=float(cfg.get("sharpening", 0.35)),
                    face_enhancement=bool(cfg.get("face_enhancement", False)),
                    crf=int(cfg.get("crf", 24)),
                    target_size_mb=cfg.get("target_size_mb"),
                    progress_cb=progress_cb,
                )
                out_w, out_h, out_size = out_meta.width, out_meta.height, out_meta.size_bytes
                actual_fmt = out_ext

            _update_job(job_id, status="uploading", progress=95, stage_message="Uploading enhanced output...")
            out_key = upscaler_storage.build_key(user_id, job_id, "output", out_path.name)
            content_type = f"{media_type}/{actual_fmt}"
            upscaler_storage.upload_file(out_path, out_key, content_type=content_type)

            elapsed = round(time.monotonic() - start_ts, 2)
            _update_job(
                job_id,
                status="completed",
                progress=100,
                stage_message="Completed",
                output_storage_key=out_key,
                output_filename=out_path.name,
                output_width=out_w,
                output_height=out_h,
                output_size_bytes=out_size,
                output_format=actual_fmt,
                warnings_json=json.dumps(warnings),
                processing_duration_sec=elapsed,
                completed_at=datetime.now(timezone.utc),
            )
    except Exception as exc:
        logger.exception("Upscale job %s failed", job_id)
        _update_job(
            job_id,
            status="failed",
            stage_message="Failed",
            error_message=str(exc)[:1000],
            processing_duration_sec=round(time.monotonic() - start_ts, 2),
        )
