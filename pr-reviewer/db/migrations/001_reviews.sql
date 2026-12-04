CREATE TABLE prreviewer_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_owner TEXT NOT NULL, repo_name TEXT NOT NULL,
  pr_number INTEGER NOT NULL, pr_title TEXT NOT NULL, pr_url TEXT NOT NULL,
  head_sha TEXT NOT NULL, base_sha TEXT NOT NULL,
  reported_model TEXT,
  focus_note TEXT,
  files_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','published')),
  summary TEXT NOT NULL,
  risk TEXT NOT NULL CHECK (risk IN ('low','medium','high')),
  published_at TEXT, published_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE prreviewer_findings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id INTEGER NOT NULL REFERENCES prreviewer_reviews(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical','major','minor','nit')),
  category TEXT NOT NULL CHECK (category IN ('bug','regression','design','security','conventions','tests','performance','other')),
  file TEXT, line_start INTEGER, line_end INTEGER,
  title TEXT NOT NULL, explanation TEXT NOT NULL, suggestion TEXT,
  confidence TEXT NOT NULL CHECK (confidence IN ('high','medium','low')),
  evidence TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','discarded')),
  outside_changes INTEGER NOT NULL DEFAULT 0 CHECK (outside_changes IN (0,1))
);
CREATE INDEX prreviewer_idx_reviews_repo ON prreviewer_reviews(repo_owner, repo_name, created_at DESC);
CREATE INDEX prreviewer_idx_findings_review ON prreviewer_findings(review_id, idx);
