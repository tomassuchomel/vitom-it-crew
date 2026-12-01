-- Školení (admin kampaně + účastníci) — veřejný formulář pro zpětnou vazbu
-- po tréninku. Admin založí kampaň se dvěma deadlines (sebehodnocení + SWOT),
-- účastník se identifikuje mailem @vitom.cz, nastaví si heslo a vyplňuje
-- přes svůj osobní odkaz /skoleni/:slug/me/:token.

CREATE TABLE IF NOT EXISTS trainings (
  id              SERIAL PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  task1_deadline  TIMESTAMPTZ NOT NULL,
  task2_deadline  TIMESTAMPTZ NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'closed')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS training_participants (
  id                  SERIAL PRIMARY KEY,
  training_id         INTEGER NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
  email               TEXT NOT NULL,
  password_hash       TEXT,
  access_token        TEXT NOT NULL UNIQUE,
  -- Strukturované odpovědi: { intro, self: {role, strengths, weaknesses, opportunity, workingOn},
  -- swot: {s, w, o, t}, plan: [{what, due}] }. Autosave merguje na BE straně.
  answers             JSONB NOT NULL DEFAULT '{}'::jsonb,
  task1_submitted_at  TIMESTAMPTZ,
  task2_submitted_at  TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (training_id, email)
);

CREATE INDEX IF NOT EXISTS idx_training_participants_training
  ON training_participants(training_id);
CREATE INDEX IF NOT EXISTS idx_training_participants_token
  ON training_participants(access_token);
