# Vertex Connect Screen Recorder

React + Tailwind frontend, FastAPI backend, PostgreSQL database.

## Quick Start (One Command)

- **Windows PowerShell:** `.\start-dev.ps1`
- **macOS / Linux:** `./start-dev.sh`

Both scripts create local `.env` files from `.env.example` if missing, install missing dependencies, and start the FastAPI backend (`http://127.0.0.1:8000`) and Vite frontend (`http://localhost:5173`).

## Manual Setup

1. Database: `docker compose up -d` (or point `DATABASE_URL` at your own PostgreSQL).
2. Backend:
   ```
   cd backend
   python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
   pip install -r requirements.txt
   cp .env.example .env     # set SECRET_KEY to a long random string
   uvicorn app.main:app --reload --port 8000
   ```
   Tables are created on first start. API docs: http://localhost:8000/docs
3. Frontend:
   ```
   cd frontend
   cp .env.example .env
   npm install && npm run dev
   ```
   Open http://localhost:5173

## Notes
- Recordings are stored on the server disk (`backend/uploads`) with metadata in PostgreSQL. Users download only on demand.
- Screen capture can't exceed the display's resolution; a 4K choice on a 1080p screen records at 1080p. The live screen shows the actual capture size.
- Screen capture needs HTTPS (or localhost) and a desktop browser.
- Before production: use a strong SECRET_KEY, serve over HTTPS, restrict CORS_ORIGINS, and consider S3-compatible storage and Alembic migrations.

## Admin User Management

The admin console uses a separate administrator JWT stored independently from user sessions. Admin API requests use the same `VITE_API_URL` setting as the rest of the frontend; the backend CORS allow-list is configured with `CORS_ORIGINS`.

### Roles and invitations

- The account matching `INITIAL_ADMIN_EMAIL` is the immutable primary Super Admin. Administrator-management operations fail closed if that account is missing, inactive, or not a Super Admin.
- Admins can manage user access and review user, membership, activity, and recording analytics. Analysts have read-only access to aggregate recording, resolution, revenue, and payment reports; they cannot access user or administrator directories.
- Only the primary Super Admin can invite or change administrator access. Invitations are stored with hashed, single-use activation tokens that expire after 48 hours. When SMTP is configured, invitation and resend requests send email and persist the delivery result. Without SMTP, no email is sent and the UI explicitly offers a secure manual-link fallback. Resending rotates the token and invalidates the previous link. Set `FRONTEND_BASE_URL` to the deployed frontend origin.
- Configure optional mail delivery in `backend/.env` using `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM_EMAIL`, and `SMTP_USE_TLS`. If the server requires authentication, also set `SMTP_USERNAME` and `SMTP_PASSWORD`; never commit credentials. Delivery status is stored per invitation. SMTP configuration is not treated as proof of provider connectivity until a send succeeds.
- The invitation and notification tables are created by existing startup schema initialization for new databases. Environments applying SQL migrations explicitly should apply `backend/migrations/002_admin_invitations.sql`, `003_admin_notifications.sql`, `004_admin_invitation_email_delivery.sql`, and `005_unique_active_admin_invitations.sql`.
- The sidebar order is Overview, expandable User Management, expandable Recording Management, Revenue & Payments, Administrator Activity, System Activity, and Settings. Only one management accordion can be expanded at a time. The recording directory page has been removed; old directory URLs redirect to Recording Analytics. `/admin/health` redirects to System Activity.

### Activity and data limitations

User activity and administrator audit events are separate. The user activity view uses recorded registrations, successful logins, known-account failed sign-ins, saved recording uploads, renames, downloads, and deletions. The backend does not record user logout, screen-recording start/completion, editor changes, or failed operations for unknown accounts; those events are not presented as if they were available. Administrator changes and exports are read from `AdminAuditLog`.

Overview shows six key metrics and separate registration and recording trends. Recording Analytics reports total recordings, average duration, recorded storage, and a daily trend. Resolution categories use only stored `width` and `height` values; dimensions outside the exact 720p, 1080p, 2K, and 4K mappings are grouped as Other / Custom.

Revenue and payment views show only existing `Payment` rows; no payment gateway or transaction-ingestion endpoint is configured in this application. Monthly and annual values are calculated from persisted succeeded payments, and empty results do not indicate zero real-world transactions. Financial data has not been independently reconciled with a provider.

### Administrator notifications and System Activity

Notifications are stored per active administrator in `admin_notifications`; read state is private to each administrator. The bell polls every 30 seconds and supports unread counts, individual and bulk read actions, and a filterable, paginated history. `GET /api/admin/notifications`, `GET /api/admin/notifications/unread-count`, `PATCH /api/admin/notifications/{id}/read`, and `POST /api/admin/notifications/read-all` require the `notifications:read` administrator permission. Registration, repeated failed-login lockouts, user status changes, administrator invitations/activation/access changes, persisted upscaler failures, and recorded backend 5xx responses generate notifications from their actual source events. User and administrator alerts are limited to roles allowed to see the related directory; analysts can see their own non-PII notifications.

The application has no payment-ingestion endpoint or subscription-expiry worker, so payment, refund, and expiry notifications are not generated. Database outages cannot reliably be written to the same database as notifications; the live health endpoint reports the current database state instead. Storage status checks the configured local recording directory; remote upscaler storage is reported as configured but unverified. System Activity reports whether Gemini and the configured upscaler executables are present, without claiming external connectivity or model health. Persisted upscaler-job counts are available, but this deployment has no worker heartbeat, so worker process health is not claimed. No storage-warning threshold is configured, so the dashboard does not generate threshold-based alerts.

Run the app on Windows with `.\start-dev.ps1`, or start PostgreSQL and the services independently: from `backend/`, activate the virtual environment and run `uvicorn app.main:app --reload --port 8000`; from `frontend/`, run `npm install` once and `npm run dev`. The frontend uses `VITE_API_URL` (default `http://localhost:8000/api`); the backend `CORS_ORIGINS` must include the exact frontend origin. For local development, include both `http://localhost:5173` and `http://127.0.0.1:5173` in `backend/.env`; an existing `.env` overrides the code defaults and `.env.example`. PostgreSQL is required for a live backend run; SQLite-backed tests do not require it.

For integration checks, open `http://localhost:8000/docs`, call `/api/admin/auth/login`, then authorize Swagger with the returned administrator bearer token. Check `/api/admin/system/health` and `/api/admin/settings`, then create and resend an administrator invitation to verify the recorded SMTP status. The API remains accessible independently at `http://localhost:8000`; an HTTP response from Swagger does not prove that SMTP or a payment provider is operational.

Run focused backend tests from `backend/` with `python -m pytest tests/test_admin_user_management.py -q`, the full backend suite with `python -m pytest -q`, and verify the frontend with `npm run build` from `frontend/`. Install Playwright's Chromium once with `npx playwright install chromium` if it is not already available, then run the admin UI tests with `npm run test:e2e` from `frontend/`; these tests intercept API calls and do not require PostgreSQL or present fixture values as live platform data.
