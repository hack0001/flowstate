-- =============================================================
-- FlowState — Audio for Motion (Reference Bank + Animation Plans)
--
-- Reference clips:
--   audio_notes      — what you hear: music, beat, sound effects (your words)
--   audio_sheet_path — JPEG "audio sheet": waveform + detected hits by frame number
--   audio_bpm        — estimated tempo of the clip
--   audio_onsets     — detected hits/beats, as frame numbers at 30 fps from the in point
--   has_audio        — whether the recording captured sound
-- Animation Plans:
--   motion_plans.audio      — music track, mood, tempo, voiceover and SFX notes for the video
--   motion_shots.audio_notes — sound / SFX cues for one shot
--
-- Needs 060, 071, 073. Safe to re-run. RUN IN SUPABASE SQL EDITOR
-- =============================================================

alter table motion_reference_clips add column if not exists audio_notes      text;
alter table motion_reference_clips add column if not exists audio_sheet_path text;
alter table motion_reference_clips add column if not exists audio_bpm        numeric;
alter table motion_reference_clips add column if not exists audio_onsets     int[];
alter table motion_reference_clips add column if not exists has_audio        boolean;

alter table motion_plans add column if not exists audio       jsonb not null default '{}'::jsonb;
alter table motion_shots add column if not exists audio_notes text;

-- Make the API see the new columns straight away.
notify pgrst, 'reload schema';
