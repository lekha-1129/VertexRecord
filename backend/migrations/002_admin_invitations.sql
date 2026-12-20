-- Migration 002: single-use administrator activation invitations.
-- Safe to apply repeatedly; existing administrator accounts are unchanged.

CREATE TABLE IF NOT EXISTS admin_invitations (
    id UUID PRIMARY KEY,
    full_name VARCHAR(80) NOT NULL,
    email VARCHAR(254) NOT NULL,
    role VARCHAR(30) NOT NULL,
    token_hash VARCHAR(64) UNIQUE NOT NULL,
    invited_by UUID NULL REFERENCES admin_users(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_admin_invitations_email ON admin_invitations(email);
CREATE INDEX IF NOT EXISTS ix_admin_invitations_invited_by ON admin_invitations(invited_by);
CREATE INDEX IF NOT EXISTS ix_admin_invitations_expires_at ON admin_invitations(expires_at);
CREATE INDEX IF NOT EXISTS ix_admin_invitations_created_at ON admin_invitations(created_at);
