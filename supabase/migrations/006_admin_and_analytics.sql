-- Add selected vs actual resolution metadata to public.recordings
ALTER TABLE public.recordings
    ADD COLUMN IF NOT EXISTS selected_quality VARCHAR(20) NULL,
    ADD COLUMN IF NOT EXISTS selected_width INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS selected_height INTEGER NOT NULL DEFAULT 0;
