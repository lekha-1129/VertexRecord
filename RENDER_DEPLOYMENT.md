# Render Docker Deployment Guide

## 1. Create a Render Account
1. Go to https://render.com and sign up or log in with your GitHub account.

## 2. Connect Your GitHub Repository
1. Push your latest code to your GitHub repository (`main` branch).
2. In Render, click **New +** -> **Web Service** (or **Blueprint** to use `render.yaml`).
3. Authorize Render to access your GitHub repository and select `VertexRecord`.

## 3. Configure the Docker Web Service
If creating manually (without Blueprint):
- **Environment / Runtime:** `Docker`
- **Root Directory:** `.` (repository root)
- **Dockerfile Path:** `./backend/Dockerfile`
- **Docker Build Context Directory:** `./backend`
- **Health Check Path:** `/health`

## 4. Configure Environment Variables
In the Render service **Environment** tab, add:
- `APP_ENV` = `production`
- `DATABASE_URL` = your Supabase PostgreSQL connection string (`postgresql+psycopg2://...sslmode=require`)
- `SECRET_KEY` = a long random secret string
- `CORS_ORIGINS` = your deployed frontend URL(s), e.g. `https://your-frontend.vercel.app`
- `SUPABASE_URL` = your Supabase Project URL
- `SUPABASE_ANON_KEY` = your Supabase anon/public key
- `SUPABASE_SERVICE_ROLE_KEY` = your Supabase service_role key
- `SUPABASE_JWT_SECRET` = your Supabase JWT secret

*(Never commit real secrets to Git or `render.yaml`.)*

## 5. Deploy & Verify
1. Click **Create Web Service** (or **Deploy**).
2. Wait for the Docker build and health check (`/health`) to turn green.
3. Copy your public URL from the top of the Render service dashboard (e.g., `https://<your-service>.onrender.com`).
4. Verify `/health` in your browser: `https://<your-service>.onrender.com/health`.

## 6. Inspect Logs & Redeploy
- **Logs:** Open the **Logs** tab in your Render service dashboard.
- **Auto-Redeploy:** With `autoDeploy: true`, pushing to `main` on GitHub automatically triggers a new Docker build and deployment.
