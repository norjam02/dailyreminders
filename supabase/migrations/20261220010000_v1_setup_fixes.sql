-- v1 setup fixes (Dec 20 pre-launch review)
--
-- 1. Someone approved to join a circle is told, so they know they're in and
--    open the app (which registers their phone for alerts).
-- 2. Deleting the account of the person who checks in, or of an organizer,
--    also deletes the "checked in" notifications that carried their typed
--    messages, as the privacy policy promises.
-- 3. Sent notifications are kept for 7 days, then deleted every night.

-- ---------------------------------------------------------------------------
-- 1. "You're in" on approval
-- ---------------------------------------------------------------------------

create or replace function public.approve_member(p_circle uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_circle_name text;
begin
  if not public.is_organizer(p_circle) then
    raise exception 'Only the person who set up this circle can approve people.';
  end if;
  if not public.circle_is_active(p_circle) then
    raise exception 'Subscribe to add people to your circle.';
  end if;
  select name into v_circle_name from public.circles where id = p_circle for update;

  if (
    select count(*) from public.circle_members
    where circle_id = p_circle and status = 'active'
  ) >= public.circle_member_limit(p_circle) then
    raise exception 'Your circle is full. Upgrade your plan, or remove someone first.';
  end if;

  update public.circle_members
  set status = 'active', approved_at = now()
  where circle_id = p_circle and user_id = p_user and status = 'pending';

  if not found then
    raise exception 'No one is waiting for approval with that account.';
  end if;

  insert into public.notification_outbox (user_id, title, body, data)
  values (
    p_user,
    'You''re in ' || coalesce(v_circle_name, 'the') || '''s circle',
    'You''ll see their check-ins and hear if one is missed.',
    jsonb_build_object('type', 'member_approved', 'circle_id', p_circle)
  );
end;
$$;

revoke execute on function public.approve_member(uuid, uuid) from public, anon;
grant execute on function public.approve_member(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Account deletion reaches the notifications that carried messages
-- ---------------------------------------------------------------------------

create or replace function public.delete_account_data(p_user uuid)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_photo_circles uuid[];
  v_parent_circles uuid[];
begin
  -- Circles where they check in now (not ones they used to), so the next
  -- person's photos and messages are never touched.
  select coalesce(array_agg(m.circle_id), '{}') into v_parent_circles
  from public.circle_members m
  join public.circles c on c.id = m.circle_id
  where m.user_id = p_user and m.role = 'parent' and m.status <> 'removed'
    and c.organizer_id <> p_user;

  select coalesce(array_agg(distinct c.id), '{}') into v_photo_circles
  from public.circles c
  where c.organizer_id = p_user or c.id = any (v_parent_circles);

  update public.checkins set photo_path = null
  where circle_id = any (v_photo_circles) and photo_path is not null;

  update public.checkins set quick_reply = null
  where circle_id = any (v_parent_circles) and quick_reply is not null;

  update public.checkin_plans set call_phone = null
  where circle_id = any (v_parent_circles);

  -- "Checked in" notifications copy the typed message into their body.
  delete from public.notification_outbox
  where data ->> 'type' = 'checked_in'
    and data ->> 'circle_id' = any (select unnest(v_photo_circles)::text);

  -- Their check-ins stop, so the organizer hears it.
  insert into public.notification_outbox (user_id, title, body, data)
  select c.organizer_id,
         coalesce(p.display_name, 'The person who checks in') || ' left the circle',
         'Daily check-ins have stopped. You can send them a new code from Invite.',
         jsonb_build_object('type', 'member_left', 'circle_id', c.id)
  from public.circles c
  left join public.profiles p on p.id = p_user
  where c.id = any (v_parent_circles);

  delete from public.circles where organizer_id = p_user;

  update public.invites set redeemed_by = null where redeemed_by = p_user;
  update public.checkin_plans set updated_by = null where updated_by = p_user;
  delete from public.invite_attempts where user_id = p_user;

  return v_photo_circles;
end;
$$;
revoke execute on function public.delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_data(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Sent notifications are deleted after 7 days
-- ---------------------------------------------------------------------------

create or replace function public.purge_sent_notifications(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.notification_outbox
  where sent_at is not null and sent_at < p_now - interval '7 days';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.purge_sent_notifications(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule(
      'dailyreminders-purge-notifications',
      '17 4 * * *',
      'select public.purge_sent_notifications();'
    );
  end if;
end;
$$;
