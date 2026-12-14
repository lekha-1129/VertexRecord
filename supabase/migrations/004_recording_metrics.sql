-- Add view and download counters to public.recordings
ALTER TABLE public.recordings
    ADD COLUMN IF NOT EXISTS views_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS downloads_count INTEGER NOT NULL DEFAULT 0;
