-- =============================================================
-- FlowState — Reference clip frames and recordings
--
-- So Claude can see the motion of a reference clip, each clip can carry:
--   frame_sheets    — JPEG contact sheets (frames in order, each labelled with
--                     its frame number at 30 fps) in the motion-references bucket
--   recording_path  — a WebM recording of the clip (YouTube clips are recorded
--                     from the player with "Record for Claude")
--   frames_fps      — how many frames per second were sampled into the sheets
--   frames_count    — how many frames the sheets hold
--
--   motion_shots.output_url — link to the built clip (Drive), shown in Animation Plans
--
-- Needs 060 and 071. Safe to re-run. RUN IN SUPABASE SQL EDITOR
-- =============================================================

alter table motion_reference_clips add column if not exists frame_sheets   text[] not null default '{}';
alter table motion_reference_clips add column if not exists recording_path text;
alter table motion_reference_clips add column if not exists frames_fps     numeric;
alter table motion_reference_clips add column if not exists frames_count   int;

-- Animation Plans: link to the finished clip (e.g. its Google Drive file), set when a shot is built.
alter table motion_shots add column if not exists output_url text;

-- Make the API see the new columns straight away.
notify pgrst, 'reload schema';
