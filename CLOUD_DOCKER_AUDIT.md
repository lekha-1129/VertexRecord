# Cloud Docker Migration Audit (`CLOUD_DOCKER_AUDIT.md`)

## 1. Existing Docker & Backend Configuration
- **Dockerfile (`backend/Dockerfile`):**
  - Base image: `python:3.11-slim`
  - Installs `curl` and `requirements.txt`, copies `app/`, creates `/app/uploads`, exposes `8000`.
  - **Gap:** Currently runs as `root` user (no non-root user), hardcodes `--port 8000` instead of `${PORT:-8000}`, and healthcheck points to `/api/health` (no `/health` alias).
- **Docker Compose (`docker-compose.yml`):**
  - Runs `backend` on `8000:8000` with `env_file: .env`, `backend_uploads` volume, and `unless-stopped` restart policy.
  - `db` (`postgres:16`) is isolated under `profiles: ["local-db"]`, so it does not start by default when using Supabase Cloud.
- **FastAPI Entry Point (`backend/app/main.py`):**
  - Exposes `/api/health` (no `/health` route yet).
  - `lifespan` runs `Base.metadata.create_all(engine)`.
  - CORS is configured via `CORS_ORIGINS` env var.
- **Environment Variables (`.env.example` / `backend/app/config.py`):**
  - Uses `DATABASE_URL`, `SECRET_KEY`, `CORS_ORIGINS`, `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `LOG_LEVEL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`.
  - **Gap:** Missing `APP_ENV` and `PORT` documentation in `.env.example`.

## 2. What Needs Modification for Render Cloud Deployment
1. Add `/health` endpoint (alongside `/api/health`) so Render's default health check path works.
2. Support dynamic `PORT` environment variable in `backend/Dockerfile` (`uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`).
3. Run the container as a non-root user (`appuser`) in `backend/Dockerfile`.
4. Add `render.yaml` Blueprint configuration with `env: docker`, `dockerfilePath: ./backend/Dockerfile`, `dockerContext: ./backend`, and `healthCheckPath: /health`.
5. Document manual Render deployment steps in `RENDER_DEPLOYMENT.md`.
