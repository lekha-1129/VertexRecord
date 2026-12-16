# Supabase Setup Guide

1. Create a new project at https://supabase.com.
2. Open **SQL Editor** and run `supabase/migrations/001_initial_schema.sql`.
3. Copy your project credentials from **Project Settings -> API** and **Database**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (backend only — never expose in Flutter)
   - `SUPABASE_JWT_SECRET`
   - `DATABASE_URL` (PostgreSQL connection string with `?sslmode=require`)
4. Copy `.env.example` to `.env` and fill in the values.
