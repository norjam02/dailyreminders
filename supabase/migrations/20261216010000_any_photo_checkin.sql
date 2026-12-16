-- Any photo counts for a check-in.
--
-- The person checking in now chooses, each time, between a tap and a photo of
-- anything (taken then or picked from their phone). The organizer no longer
-- sets a mode or a photo subject, so:
--  1. The push says the same thing whatever checkin_plans.mode or photo_prompt
--     hold. Those columns stay for older app versions and are ignored.
--  2. The photo bucket also takes GIF and HEIF and files up to 10 MB, since a
--     photo picked from the library isn't always a small JPEG.

create or replace function public.checkin_prompt_text(
  p_mode public.checkin_mode,
  p_photo_prompt text,
  p_personal_note text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_personal_note), ''), 'Tap to check in, or send any photo.');
$$;

update storage.buckets
set file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'image/gif']
where id = 'checkin-photos';
