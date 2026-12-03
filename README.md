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
