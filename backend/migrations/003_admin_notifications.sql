CREATE TABLE IF NOT EXISTS admin_notifications (
    id UUID PRIMARY KEY,
    admin_id UUID NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    title VARCHAR(120) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(32) NOT NULL,
    severity VARCHAR(20) NOT NULL DEFAULT 'info',
    source_event VARCHAR(180) NOT NULL,
    related_entity_id VARCHAR(80) NULL,
    href VARCHAR(255) NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ NULL,
    CONSTRAINT uq_admin_notification_source UNIQUE (admin_id, source_event)
);

CREATE INDEX IF NOT EXISTS ix_admin_notifications_admin_id ON admin_notifications(admin_id);
CREATE INDEX IF NOT EXISTS ix_admin_notifications_category ON admin_notifications(category);
CREATE INDEX IF NOT EXISTS ix_admin_notifications_is_read ON admin_notifications(is_read);
CREATE INDEX IF NOT EXISTS ix_admin_notifications_created_at ON admin_notifications(created_at);
CREATE INDEX IF NOT EXISTS ix_admin_notification_admin_created ON admin_notifications(admin_id, created_at);
CREATE INDEX IF NOT EXISTS ix_admin_notification_admin_unread ON admin_notifications(admin_id, is_read, created_at);
