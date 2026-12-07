ALTER TABLE prreviewer_findings ADD COLUMN suggested_change TEXT;
ALTER TABLE prreviewer_findings ADD COLUMN publish_suggestion INTEGER NOT NULL DEFAULT 1 CHECK (publish_suggestion IN (0,1));
