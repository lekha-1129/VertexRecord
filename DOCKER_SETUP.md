# Docker Setup Guide

## Build and Start Backend (with Supabase Cloud)
```powershell
cp .env.example .env
docker compose up -d --build
```

## Optional: Include Local PostgreSQL for Offline Development
```powershell
docker compose --profile local-db up -d --build
```

## Inspect & Stop
```powershell
docker compose ps
docker compose logs -f backend
docker compose down
```
