# VertexRecord — Architecture Audit

## 1. Repository & Directory Structure
- `backend/` — Python FastAPI backend (`app/main.py`, `app/config.py`, `app/database.py`, `app/models.py`, `app/schemas.py`, `app/security.py`, `app/routes/auth.py`, `app/routes/recordings.py`)
- `frontend/` — React 18 + Vite + Tailwind CSS web application (`src/pages/*`, `src/components/*`, `src/api.js`, `src/AuthContext.jsx`)
- `docker-compose.yml` — Runs PostgreSQL 16 (`db` service on port `5432`)
- `README.md` — Local setup instructions

## 2. Frontend Architecture
- **Current stack:** React 18, Vite, Tailwind CSS, Axios, React Router, Framer Motion, Lucide React.
- **Note:** There is **no Flutter Windows Desktop** application in the repository yet. Screen recording is currently implemented in the browser (`frontend/src/components/Recorder.jsx`) using Web APIs.

## 3. Backend Framework & APIs
- **Framework:** FastAPI (`0.115.0`) with Uvicorn (`0.30.6`), SQLAlchemy (`2.0.35`), Pydantic (`2.9.2`), PyJWT (`2.9.0`), `bcrypt` (`4.2.0`).
- **Structure:**
  - `app/main.py`: FastAPI app, CORS middleware, lifespan (`Base.metadata.create_all(engine)`), `/api/health`.
  - `app/routes/auth.py`: Custom registration, login, and JWT token issuance.
  - `app/routes/recordings.py`: Recording upload, listing, metadata, download, and deletion.
- **Layering:** Routes currently handle DB queries and file I/O directly without separate service/repository layers or centralized error handling.

## 4. Database Schema (PostgreSQL 16)
Defined in `backend/app/models.py`:
- **`users`**:
  - `id` (UUID, PK)
  - `full_name` (String(50))
  - `email` (String(254), unique, indexed)
  - `password_hash` (String(100))
  - `failed_attempts` (Integer, default 0)
  - `locked_until` (DateTime(timezone=True), nullable)
  - `created_at` (DateTime(timezone=True))
- **`recordings`**:
  - `id` (UUID, PK)
  - `user_id` (UUID, FK -> `users.id` ON DELETE CASCADE, indexed)
  - `title` (String(100))
  - `quality` (String(10))
  - `width` (Integer, default 0)
  - `height` (Integer, default 0)
  - `duration_seconds` (Integer)
  - `size_bytes` (BigInteger)
  - `mime_type` (String(50))
  - `file_name` (String(80))
  - `created_at` (DateTime(timezone=True), indexed)
- **Migrations:** None (tables are created via `Base.metadata.create_all(engine)` on startup). No RLS policies exist.

## 5. Docker & Environment Configuration
- `docker-compose.yml` only defines `db` (`postgres:16` with `pgdata` volume).
- No `Dockerfile` or `.dockerignore` exists for the backend.
- `backend/.env.example` and `frontend/.env.example` exist.

## 6. Authentication & Authorization
- Custom email/password auth using `bcrypt` and `PyJWT` (`HS256` with `SECRET_KEY`).
- Account lockout tracking via `failed_attempts` and `locked_until`.
- Not yet integrated with Supabase Auth.

## 7. Screen Recording & File Management
- Browser-based screen capture in `frontend/src/components/Recorder.jsx`.
- Recordings are uploaded to `backend/uploads` on the server disk.
- Target architecture requires local Windows recording/encoding with metadata stored in Supabase PostgreSQL and optional backup to Supabase Storage.

## 8. Gaps & Missing Prerequisites for Target Architecture
1. **Flutter Windows Desktop:** Needs to be created (or clarified if the existing React frontend should be kept alongside it).
2. **Supabase Credentials:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and Supabase PostgreSQL `DATABASE_URL` are not yet provided.
3. **Backend Layering & Dockerization:** Needs `Dockerfile`, `.dockerignore`, service/repository layers, Supabase JWT verification, and SQL migrations with RLS.
