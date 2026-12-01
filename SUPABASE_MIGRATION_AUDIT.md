# VertexRecord — Supabase-Only Migration Audit (`SUPABASE_MIGRATION_AUDIT.md`)

## 1. Existing Architecture Overview
- **Web Frontend (`frontend/`):** React 18 + Vite + Tailwind CSS. Entry point: `frontend/src/main.jsx`.
- **Flutter Windows Desktop (`desktop/`):** Already configured with `supabase_flutter` (`AuthService`, `StorageService`, `AppConfig`).
- **FastAPI Backend (`backend/`):** Runs on port `8000` (local or Docker) and provides:
  - `POST /api/auth/register` -> Migrates directly to `supabase.auth.signUp()`
  - `POST /api/auth/login` -> Migrates directly to `supabase.auth.signInWithPassword()`
  - `GET /api/auth/me` -> Migrates directly to `supabase.auth.getUser()`
  - `GET /api/recordings` -> Migrates directly to `supabase.from('recordings').select(...)` (protected by RLS)
  - `POST /api/recordings` -> Migrates to `supabase.storage.from('recordings').upload(...)` + `supabase.from('recordings').insert(...)` (or Edge Function)
  - `GET /api/recordings/{id}/download` -> Migrates to `supabase.storage.from('recordings').createSignedUrl(...)`
  - `DELETE /api/recordings/{id}` -> Migrates to `supabase.storage.from('recordings').remove(...)` + `supabase.from('recordings').delete(...)`
- **Database (`supabase/migrations/001_initial_schema.sql`):**
  - `public.profiles`, `public.recordings`, `handle_new_user()` trigger, RLS policies, and private `recordings` storage bucket are already defined.
- **Docker:** `docker-compose.yml` and `backend/Dockerfile` are preserved for optional local development only; no longer required for cloud hosting.

## 2. Migration Plan
1. Install `@supabase/supabase-js` in `frontend/` and create `frontend/src/supabase.js`.
2. Update `frontend/src/AuthContext.jsx` to use Supabase Auth (`signUp`, `signInWithPassword`, `signOut`, `onAuthStateChange`).
3. Create a Supabase Edge Function (`supabase/functions/recordings-api/index.ts`) for any server-side validated recording metadata operations.
4. Preserve `backend/` and `docker-compose.yml` for local fallback without breaking anything.
5. Document everything in `SUPABASE_MIGRATION_REPORT.md`.
