-- Preserve historical semantic targets while excluding retired passages from
-- ordinary mention lookups. Existing indexed mentions belong to active text.
ALTER TABLE StandoffProperty ADD COLUMN isRetired INTEGER NOT NULL DEFAULT 0 CHECK(isRetired IN (0,1));
