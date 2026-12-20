-- Migration 005: prevent concurrent active invitations for the same email.
-- Accepted and revoked invitations remain in the history and do not block new invites.

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_invitations_active_email
    ON admin_invitations (LOWER(email))
    WHERE accepted_at IS NULL AND revoked_at IS NULL;
