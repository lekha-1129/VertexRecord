# AI Image & Video Upscaler — Deployment & Architecture Guide

## Overview
The AI Upscaler is implemented as an independent feature in Vertex Record:
- **Frontend:** `frontend/src/pages/UpscalerPage.jsx`, routed at `/upscaler` and linked in `frontend/src/components/Navbar.jsx` ("AI Upscaler").
- **Backend API:** `backend/app/routes/upscaler.py` (`/api/upscaler/*`).
- **Database:** `upscale_jobs` table in `backend/app/models.py` (created automatically via `ensure_schema()`).
- **Storage:** `backend/app/services/upscaler_storage.py` supporting `supabase`, `s3`, and `local` (dev fallback).

## Environment Variables
| Variable | Default | Description |
|---|---|---|
| `UPSCALER_STORAGE_BACKEND` | `local` | `supabase`, `s3`, or `local` (use `supabase` or `s3` on Render) |
| `UPSCALER_SUPABASE_BUCKET` | `upscaler-media` | Supabase Storage bucket for source/output files |
| `UPSCALER_S3_BUCKET` | `""` | S3-compatible bucket name |
| `UPSCALER_S3_ENDPOINT` | `""` | Optional S3-compatible endpoint (R2/MinIO) |
| `UPSCALER_WORKER_MODE` | `inline` | `inline` (dev) or `celery` (production GPU worker) |
| `CELERY_BROKER_URL` | `""` | Redis URL, e.g. `redis://red-xxx:6379/0` |
| `CELERY_RESULT_BACKEND` | `""` | Redis result backend URL |
| `UPSCALER_GPU_ENABLED` | `false` | Set `true` on GPU worker nodes |
| `FFMPEG_BIN` | `ffmpeg` | Path to FFmpeg binary |
| `FFPROBE_BIN` | `ffprobe` | Path to FFprobe binary |
| `REALESRGAN_BIN` | `realesrgan-ncnn-vulkan` | Path to Real-ESRGAN binary |
| `VIDEO2X_BIN` | `video2x` | Path to Video2X binary |

## GPU Worker Deployment (Recommended for Video)
Render's standard web services do not provide GPU acceleration. Run the FastAPI web app on Render and deploy the Celery worker on a GPU-enabled host (e.g., RunPod, Modal, AWS g4dn/g5, or a dedicated GPU VM):

```bash
pip install -r backend/requirements.txt
celery -A app.services.upscaler_worker.celery_app worker --loglevel=info --concurrency=2
```
