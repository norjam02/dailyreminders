-- The person checking in can type their own message, instead of picking one
-- of the organizer's preset quick replies.
--
-- respond_checkin keeps the same arguments, so older app builds still work:
-- p_quick_reply is now any text up to 200 characters (spaces tidied, blank
-- means no message). It is stored in checkins.quick_reply as before, so Home,
-- This week and the "checked in" notification show it with no other change.
-- checkin_plans.quick_replies stays in place and is no longer used.

create or replace function public.respond_checkin(
  p_checkin uuid,
  p_mode public.checkin_mode,
  p_quick_reply text default null,
  p_photo_path text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checkin public.checkins%rowtype;
  v_message text := nullif(regexp_replace(btrim(coalesce(p_quick_reply, '')), '\s+', ' ', 'g'), '');
begin
  select * into v_checkin from public.checkins where id = p_checkin for update;

  if not found or not public.has_role(v_checkin.circle_id, 'parent') then
    raise exception 'Check-in not found.';
  end if;
  if v_checkin.status = 'done' then
    raise exception 'This check-in is already done.';
  end if;

  if p_mode = 'button' then
    if p_photo_path is not null then
      raise exception 'A button check-in has no photo.';
    end if;
  elsif p_photo_path is null
     or public.photo_circle(p_photo_path) is distinct from v_checkin.circle_id then
    raise exception 'Add the photo before checking in.';
  end if;

  if char_length(v_message) > 200 then
    raise exception 'Keep the message to 200 characters.';
  end if;

  update public.checkins
  set status = 'done',
      responded_at = now(),
      response_mode = p_mode,
      quick_reply = v_message,
      photo_path = p_photo_path
  where id = p_checkin;
end;
$$;
