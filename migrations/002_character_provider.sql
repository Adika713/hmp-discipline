-- Migration 002: external character provider linkage
-- Mirrored characters carry the provider name and the provider-side identity
-- (sanitized account nickname for academy_characters / hmp_characters).
-- Standalone rows keep both columns NULL.

ALTER TABLE characters ADD COLUMN character_provider TEXT;
ALTER TABLE characters ADD COLUMN external_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_characters_external
  ON characters(character_provider, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_characters_external_id ON characters(external_id);

INSERT OR IGNORE INTO schema_version (version, applied_at, description) VALUES
  (2, 0, 'External character provider linkage');
