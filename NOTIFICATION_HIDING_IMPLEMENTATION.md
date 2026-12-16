# Notification Hiding During Screen Recording — Implementation

## Overview
Added the **Hide Notifications During Recording** privacy assistance feature to VertexRecord for **all authenticated users** (no subscription or Premium restrictions).

## Files Created / Modified
- `supabase/migrations/002_notification_hiding.sql` — Adds `hide_notifications_during_recording` and `dnd_reminder_acknowledged` boolean columns to `public.profiles` (protected by existing `auth.uid() = id` RLS policies).
- `frontend/src/components/NotificationHidingSetting.jsx` — UI toggle, explanation, reminder acknowledgement status, and **"How to enable Do Not Disturb"** modal with instructions for Windows, macOS, and Linux/ChromeOS.
- `frontend/src/components/Recorder.jsx` — Renders `<NotificationHidingSetting>` and displays a non-blocking Do Not Disturb reminder toast when starting a recording with the setting enabled.

## Browser Limitations & Privacy
- Web browsers cannot globally suppress operating-system notifications; the UI explicitly informs users of this limitation.
- No notification permissions are requested, and no notification content is read or stored.
