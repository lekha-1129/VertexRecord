-- Add notification hiding preference columns to existing public.profiles table.
-- Existing RLS policies on public.profiles already restrict SELECT/UPDATE to auth.uid() = id.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS hide_notifications_during_recording BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS dnd_reminder_acknowledged BOOLEAN NOT NULL DEFAULT FALSE;
