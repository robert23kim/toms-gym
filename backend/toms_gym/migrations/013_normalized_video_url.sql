-- Migration 013: Add normalized_video_url column to LiftingResult and
-- BowlingResult.
--
-- The analysis engine (bowling-service) now optionally returns a
-- normalized_video_url in /analyze and /analyze-lift responses. Nullable so
-- older engine responses (no key) and pre-existing rows are unaffected.
ALTER TABLE "LiftingResult"
    ADD COLUMN IF NOT EXISTS normalized_video_url TEXT;

ALTER TABLE "BowlingResult"
    ADD COLUMN IF NOT EXISTS normalized_video_url TEXT;
