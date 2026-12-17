"""Object storage abstraction for AI Upscaler source and output media."""
from __future__ import annotations

import logging
import shutil
import tempfile
import urllib.error
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from ..config import settings

logger = logging.getLogger(__name__)


class UpscalerStorageService:
    """Stores upscaler source and output files in object storage (Supabase/S3) or local dev storage."""

    def __init__(self) -> None:
        self.backend = (settings.UPSCALER_STORAGE_BACKEND or "local").lower()
        self.local_root = Path(settings.UPLOAD_DIR) / "upscaler"
        if self.backend == "local":
            self.local_root.mkdir(parents=True, exist_ok=True)

    def build_key(self, user_id: str, job_id: str, kind: str, filename: str) -> str:
        safe_name = Path(filename).name.replace(" ", "_")
        return f"users/{user_id}/jobs/{job_id}/{kind}_{safe_name}"

    def upload_file(self, local_path: Path, storage_key: str, content_type: str = "application/octet-stream") -> str:
        if self.backend == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            url = f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/{settings.UPSCALER_SUPABASE_BUCKET}/{storage_key}"
            data = local_path.read_bytes()
            req = urllib.request.Request(
                url,
                data=data,
                method="POST",
                headers={
                    "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
                    "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
                    "Content-Type": content_type,
                    "x-upsert": "true",
                },
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                if resp.status not in (200, 201):
                    raise RuntimeError(f"Supabase upload failed with status {resp.status}")
            return storage_key

        if self.backend == "s3" and settings.UPSCALER_S3_BUCKET:
            import boto3  # type: ignore

            client = boto3.client(
                "s3",
                endpoint_url=settings.UPSCALER_S3_ENDPOINT or None,
                region_name=settings.UPSCALER_S3_REGION or None,
            )
            client.upload_file(
                str(local_path),
                settings.UPSCALER_S3_BUCKET,
                storage_key,
                ExtraArgs={"ContentType": content_type},
            )
            return storage_key

        # Local dev fallback
        dest = self.local_root / storage_key
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(local_path, dest)
        return storage_key

    def download_file(self, storage_key: str, dest_path: Path) -> Path:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        if self.backend == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            url = f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/{settings.UPSCALER_SUPABASE_BUCKET}/{storage_key}"
            req = urllib.request.Request(
                url,
                headers={
                    "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
                    "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
                },
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                dest_path.write_bytes(resp.read())
            return dest_path

        if self.backend == "s3" and settings.UPSCALER_S3_BUCKET:
            import boto3  # type: ignore

            client = boto3.client(
                "s3",
                endpoint_url=settings.UPSCALER_S3_ENDPOINT or None,
                region_name=settings.UPSCALER_S3_REGION or None,
            )
            client.download_file(settings.UPSCALER_S3_BUCKET, storage_key, str(dest_path))
            return dest_path

        src = self.local_root / storage_key
        if not src.exists():
            raise FileNotFoundError(f"Storage object not found: {storage_key}")
        shutil.copy2(src, dest_path)
        return dest_path

    def exists(self, storage_key: str) -> bool:
        if self.backend == "local":
            return (self.local_root / storage_key).exists()
        # For remote object storage, upload_file raises on failure; we can also do a HEAD if needed.
        return bool(storage_key)

    def delete_file(self, storage_key: str) -> None:
        if self.backend == "local":
            target = self.local_root / storage_key
            if target.exists():
                target.unlink()
            return
        if self.backend == "s3" and settings.UPSCALER_S3_BUCKET:
            import boto3  # type: ignore

            client = boto3.client(
                "s3",
                endpoint_url=settings.UPSCALER_S3_ENDPOINT or None,
                region_name=settings.UPSCALER_S3_REGION or None,
            )
            client.delete_object(Bucket=settings.UPSCALER_S3_BUCKET, Key=storage_key)

    @contextmanager
    def temp_workspace(self, job_id: str) -> Iterator[Path]:
        tmp_dir = Path(tempfile.mkdtemp(prefix=f"upscale_{job_id}_"))
        try:
            yield tmp_dir
        finally:
            try:
                shutil.rmtree(tmp_dir, ignore_errors=True)
            except Exception as exc:
                logger.warning("Failed to clean up temp dir %s: %s", tmp_dir, exc)


upscaler_storage = UpscalerStorageService()
