-- Migration 004: track administrator invitation email delivery.
-- Safe to apply repeatedly; existing invitations remain valid.

ALTER TABLE admin_invitations
    ADD COLUMN IF NOT EXISTS email_delivery_status VARCHAR(24) NOT NULL DEFAULT 'not_configured';

ALTER TABLE admin_invitations
    ADD COLUMN IF NOT EXISTS email_delivery_error VARCHAR(255) NULL;

ALTER TABLE admin_invitations
    ADD COLUMN IF NOT EXISTS email_sent_at TIMESTAMPTZ NULL;
