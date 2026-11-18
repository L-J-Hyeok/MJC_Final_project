-- Admin dashboard public & maintenance announcements
CREATE TABLE IF NOT EXISTS public.admin_announcements (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  body VARCHAR(400) NOT NULL,
  level VARCHAR(16) NOT NULL DEFAULT 'info',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by VARCHAR(254) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NULL
);
