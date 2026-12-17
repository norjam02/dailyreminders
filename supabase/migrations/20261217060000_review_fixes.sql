-- Fixes from the Dec 17 review, before the first store builds.
--
-- 1. A new phone for the person who checks in. The organizer can make a new
--    code for them at any time (lost phone, signed out, reinstalled). When
--    it's used, the new account takes over and the old one is removed, with
--    the history kept. Only the newest such code works: making or using one
--    retires the others, so a spare code can't be used by someone else.
-- 2. The join screen can show who the code is from before anyone types a
--    name, and the name the person who checks in confirms becomes the
--    circle's name, so everyone sees the same name.
-- 3. Code guessing is limited across all accounts too, not only per account.
-- 4. "Remind me in 30 minutes" always sends that reminder before a check-in
--    counts as missed, whatever the reminder setting.
-- 5. The organizer hears when the person who checks in leaves or deletes
--    their account, because check-ins stop.
-- 6. The welcome message and photo move to their own table that only active
--    members can read; people waiting for approval see the circle's name only,
--    as the privacy policy says. The same goes for the subscription details.
-- 7. Phone numbers may start with "(", like (612) 555-0134.
-- 8. Deleting the account of the person who checks in also clears their typed
--    messages and the phone number to call them on.

-- ---------------------------------------------------------------------------
-- Code-guessing limits, shared by the preview and the join
-- ---------------------------------------------------------------------------

create function public.check_invite_attempts(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (
    select count(*) from public.invite_attempts
    where user_id = p_user and attempted_at > now() - interval '1 hour'
  ) >= 10 then
    raise exception 'Too many codes tried. Wait an hour, or ask for a new code.';
  end if;
  -- Anonymous accounts are free, so a per-account limit alone can be
  -- sidestepped. A burst of wrong codes from everyone pauses guessing.
  if (
    select count(*) from public.invite_attempts
    where attempted_at > now() - interval '10 minutes'
  ) >= 300 then
    raise exception 'Too many codes tried right now. Wait a few minutes and try again.';
  end if;
end;
$$;

revoke execute on function public.check_invite_attempts(uuid) from public, anon, authenticated;

create index if not exists invite_attempts_time_idx on public.invite_attempts (attempted_at);

-- ---------------------------------------------------------------------------
-- 1. Codes for the person who checks in
-- ---------------------------------------------------------------------------

create or replace function public.create_invite(p_circle uuid, p_role public.member_role)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text;
  v_parent uuid;
  v_organizer uuid;
begin
  if not public.is_organizer(p_circle) then
    raise exception 'Only the person who set up this circle can invite people.';
  end if;
  if not public.circle_is_active(p_circle) then
    raise exception 'Subscribe to invite people to your circle.';
  end if;

  if p_role = 'parent' then
    select organizer_id into v_organizer from public.circles where id = p_circle;
    select user_id into v_parent from public.circle_members
    where circle_id = p_circle and role = 'parent' and status <> 'removed';

    if v_parent is not null and v_parent = v_organizer then
      raise exception 'You check in yourself in this circle.';
    end if;
    -- A code that replaces the person who checks in doesn't add anyone.
    if v_parent is null
       and public.circle_member_count(p_circle) >= public.circle_member_limit(p_circle) then
      raise exception 'Your circle is full. Upgrade your plan to add more people.';
    end if;

    -- Once someone checks in, only the newest code for a new phone works, so a spare
    -- can't be used to take their place. Before anyone has joined, earlier codes keep
    -- working (the first one used retires the rest), so making a code for someone else
    -- never breaks the one already sent.
    if v_parent is not null then
      update public.invites
      set expires_at = now()
      where circle_id = p_circle and role = 'parent'
        and redeemed_at is null and expires_at > now();
    end if;
  elsif public.circle_member_count(p_circle) >= public.circle_member_limit(p_circle) then
    raise exception 'Your circle is full. Upgrade your plan to add more people.';
  end if;

  loop
    v_code := public.new_invite_code();
    begin
      insert into public.invites (code, circle_id, role, created_by)
      values (v_code, p_circle, p_role, v_uid);
      return v_code;
    exception when unique_violation then
      -- Rare collision with an older code; draw again.
    end;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. What a code is for, before joining
-- ---------------------------------------------------------------------------

-- Returns the code's role, the circle's name and the organizer's name, or
-- null for a code that doesn't work (counted like a wrong guess).
create function public.invite_preview(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_invite public.invites%rowtype;
  v_circle_name text;
  v_organizer_name text;
  v_replaces boolean;
begin
  if v_uid is null then
    raise exception 'Sign in first.';
  end if;
  perform public.check_invite_attempts(v_uid);

  select * into v_invite from public.invites where code = upper(btrim(p_code));
  if not found or v_invite.redeemed_at is not null or v_invite.expires_at < now() then
    insert into public.invite_attempts (user_id) values (v_uid);
    return null;
  end if;

  select c.name, p.display_name into v_circle_name, v_organizer_name
  from public.circles c
  join public.profiles p on p.id = c.organizer_id
  where c.id = v_invite.circle_id;

  v_replaces := v_invite.role = 'parent' and exists (
    select 1 from public.circle_members
    where circle_id = v_invite.circle_id and role = 'parent' and status <> 'removed'
      and user_id <> v_uid
  );

  return jsonb_build_object(
    'role', v_invite.role,
    'circle_name', v_circle_name,
    'organizer_name', v_organizer_name,
    'replaces', v_replaces
  );
end;
$$;

revoke execute on function public.invite_preview(text) from public, anon;
grant execute on function public.invite_preview(text) to authenticated;

create or replace function public.redeem_invite(p_code text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_invite public.invites%rowtype;
  v_existing public.member_status;
  v_status public.member_status;
  v_organizer uuid;
  v_circle_name text;
  v_name text := btrim(coalesce(p_display_name, ''));
  v_old_parent uuid;
  v_old_joined timestamptz;
  v_replacing boolean := false;
begin
  if v_uid is null then
    raise exception 'Sign in first.';
  end if;
  if v_name = '' then
    raise exception 'Add your name so your circle knows it''s you.';
  end if;

  perform public.check_invite_attempts(v_uid);

  select * into v_invite
  from public.invites
  where code = upper(btrim(p_code))
  for update;

  if not found or v_invite.redeemed_at is not null or v_invite.expires_at < now() then
    insert into public.invite_attempts (user_id) values (v_uid);
    return null;
  end if;

  if not public.circle_is_active(v_invite.circle_id) then
    raise exception 'This circle isn''t active yet. Ask the person who invited you to finish setting it up.';
  end if;

  -- One join at a time per circle, so two people can't both take the last place.
  select organizer_id, name into v_organizer, v_circle_name
  from public.circles where id = v_invite.circle_id for update;

  select status into v_existing
  from public.circle_members
  where circle_id = v_invite.circle_id and user_id = v_uid;

  if found and v_existing <> 'removed' then
    raise exception 'You are already in this circle.';
  end if;

  if v_invite.role = 'parent' then
    select user_id, joined_at into v_old_parent, v_old_joined
    from public.circle_members
    where circle_id = v_invite.circle_id and role = 'parent' and status <> 'removed';

    if v_old_parent is not null then
      if v_old_parent = v_organizer then
        raise exception 'Someone in this circle already checks in.';
      elsif v_old_joined > v_invite.created_at then
        raise exception 'This code is out of date. Ask the person who invited you for a new one.';
      end if;
      v_replacing := true;
    end if;
  end if;

  if not v_replacing
     and public.circle_member_count(v_invite.circle_id) >= public.circle_member_limit(v_invite.circle_id) then
    raise exception 'This circle is full. Ask the person who invited you to make room or upgrade their plan.';
  end if;

  insert into public.profiles (id, display_name)
  values (v_uid, v_name)
  on conflict (id) do update set display_name = excluded.display_name;

  if v_replacing then
    -- The old phone's account steps aside; its check-ins stay with the circle.
    update public.circle_members
    set status = 'removed'
    where circle_id = v_invite.circle_id and user_id = v_old_parent;
  end if;

  v_status := case when v_invite.role = 'parent' then 'active' else 'pending' end;

  begin
    if v_existing is not null then
      update public.circle_members
      set role = v_invite.role, status = v_status, joined_at = now(),
          approved_at = case when v_status = 'active' then now() end
      where circle_id = v_invite.circle_id and user_id = v_uid;
    else
      insert into public.circle_members (circle_id, user_id, role, status, approved_at)
      values (v_invite.circle_id, v_uid, v_invite.role, v_status,
              case when v_status = 'active' then now() end);
    end if;
  exception when unique_violation then
    raise exception 'Someone in this circle already checks in.';
  end;

  update public.invites
  set redeemed_by = v_uid, redeemed_at = now()
  where code = v_invite.code;

  if v_invite.role = 'parent' then
    -- Any other code for this role stops working.
    update public.invites
    set expires_at = now()
    where circle_id = v_invite.circle_id and role = 'parent'
      and redeemed_at is null and expires_at > now();

    -- Check-ins whose time passed before anyone could be asked would be
    -- prompted and marked missed in the same minute. Drop them.
    delete from public.checkins
    where circle_id = v_invite.circle_id
      and status = 'pending' and prompted_at is null and scheduled_for <= now();

    -- The name the person chose is the circle's name, so everyone sees one name.
    if v_name <> v_circle_name then
      update public.circles set name = left(v_name, 60) where id = v_invite.circle_id;
    end if;
  end if;

  if v_organizer is not null and v_organizer <> v_uid then
    if v_replacing then
      insert into public.notification_outbox (user_id, title, body, data)
      values (
        v_organizer,
        v_name || ' is set up on a new phone',
        'Check-ins go to this phone from now on.',
        jsonb_build_object('type', 'member_joined', 'circle_id', v_invite.circle_id)
      );
    elsif v_status = 'active' then
      insert into public.notification_outbox (user_id, title, body, data)
      values (
        v_organizer,
        v_name || ' joined',
        'Daily check-ins start at the next time you picked. You''ll hear if one is missed.',
        jsonb_build_object('type', 'member_joined', 'circle_id', v_invite.circle_id)
      );
    else
      insert into public.notification_outbox (user_id, title, body, data)
      values (
        v_organizer,
        v_name || ' wants to join ' || v_circle_name || '''s circle',
        'Open DailyPulse to approve or decline.',
        jsonb_build_object('type', 'join_request', 'circle_id', v_invite.circle_id)
      );
    end if;
  end if;

  return v_invite.circle_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. "Remind me in 30 minutes"
-- ---------------------------------------------------------------------------

-- A check-in that was put off is never marked missed until 15 minutes after
-- the reminder it was put off to.
create or replace function public.checkin_deadline(
  p_scheduled timestamptz,
  p_wait_minutes int,
  p_snoozed_until timestamptz
)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select greatest(
    p_scheduled
      + make_interval(mins => p_wait_minutes)
      + case when p_snoozed_until is null then interval '0' else interval '30 minutes' end,
    coalesce(p_snoozed_until + interval '15 minutes', p_scheduled)
  );
$$;

create or replace function public.scheduler_tick(p_now timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 1. Create today's and tomorrow's check-ins, in the parent's time zone.
  --    Only future times, so a new plan never starts with a miss.
  insert into public.checkins (circle_id, scheduled_for)
  select p.circle_id, slot.at
  from public.checkin_plans p
  cross join lateral unnest(p.times) as t (at_time)
  cross join lateral (
    values ((p_now at time zone p.timezone)::date),
           ((p_now at time zone p.timezone)::date + 1)
  ) as d (local_day)
  cross join lateral (
    select ((d.local_day + t.at_time) at time zone p.timezone) as at
  ) as slot
  where slot.at > p_now
    and public.circle_parent(p.circle_id) is not null
    and public.circle_is_active(p.circle_id)
  on conflict (circle_id, scheduled_for) do nothing;

  -- 2. Prompt the parent at check-in time.
  with due as (
    update public.checkins c
    set prompted_at = p_now, last_notified_at = p_now
    from public.checkin_plans p
    where p.circle_id = c.circle_id
      and c.status = 'pending'
      and c.prompted_at is null
      and c.scheduled_for <= p_now
      and public.circle_parent(c.circle_id) is not null
      and public.circle_is_active(c.circle_id)
    returning c.id, c.circle_id, p.mode, p.photo_prompt, p.personal_note
  )
  insert into public.notification_outbox (user_id, title, body, data)
  select public.circle_parent(due.circle_id),
         'Time to say hello',
         public.checkin_prompt_text(due.mode, due.photo_prompt, due.personal_note),
         jsonb_build_object('type', 'checkin', 'checkin_id', due.id, 'circle_id', due.circle_id)
  from due;

  -- 3. Remind the parent, by firmness, while not paused by Later. The
  --    reminder they asked for with Later always comes, once.
  with due as (
    update public.checkins c
    set reminders_sent = c.reminders_sent + 1, last_notified_at = p_now
    from public.checkin_plans p
    where p.circle_id = c.circle_id
      and c.status = 'pending'
      and c.prompted_at is not null
      and (c.snoozed_until is null or c.snoozed_until <= p_now)
      and p_now < public.checkin_deadline(c.scheduled_for, p.wait_minutes, c.snoozed_until)
      and public.circle_parent(c.circle_id) is not null
      and (
        (c.snoozed_until is not null and c.last_notified_at < c.snoozed_until)
        or
        (p.firmness = 'normal'
          and c.reminders_sent < 2
          and p_now >= c.last_notified_at + interval '20 minutes')
        or
        (p.firmness = 'persistent'
          and p_now >= c.last_notified_at + interval '10 minutes')
      )
    returning c.id, c.circle_id, p.mode, p.photo_prompt, p.personal_note
  )
  insert into public.notification_outbox (user_id, title, body, data)
  select public.circle_parent(due.circle_id),
         'Just a reminder',
         public.checkin_prompt_text(due.mode, due.photo_prompt, due.personal_note),
         jsonb_build_object('type', 'checkin', 'checkin_id', due.id, 'circle_id', due.circle_id)
  from due;

  -- 4. Mark misses and alert the organizer. When the parent is the organizer,
  --    there's no one to alert first, so the rest of the circle hears now.
  with missed as (
    update public.checkins c
    set status = 'missed',
        organizer_alerted_at = p_now,
        circle_alerted_at = case
          when ci.organizer_id = public.circle_parent(c.circle_id) then p_now
        end
    from public.checkin_plans p, public.circles ci
    where p.circle_id = c.circle_id
      and ci.id = c.circle_id
      and c.status = 'pending'
      and c.prompted_at is not null
      and p_now >= public.checkin_deadline(c.scheduled_for, p.wait_minutes, c.snoozed_until)
    returning c.id, c.circle_id, c.scheduled_for, p.timezone, ci.organizer_id,
              ci.organizer_id = public.circle_parent(c.circle_id) as parent_organizes
  )
  insert into public.notification_outbox (user_id, title, body, data)
  select m.user_id,
         coalesce(parent.display_name, 'Someone in your circle') || ' hasn''t checked in',
         'Nothing yet from the ' || public.local_time_label(missed.scheduled_for, missed.timezone)
           || ' check-in. A call might be good.',
         jsonb_build_object('type', 'missed', 'checkin_id', missed.id, 'circle_id', missed.circle_id)
  from missed
  join public.circle_members m
    on m.circle_id = missed.circle_id
   and m.status = 'active'
   and m.role <> 'parent'
   and (m.user_id = missed.organizer_id or missed.parent_organizes)
  left join public.profiles parent on parent.id = public.circle_parent(missed.circle_id);

  -- 5. Still missed 15 minutes later: alert everyone else active in the circle.
  with still_missed as (
    update public.checkins c
    set circle_alerted_at = p_now
    from public.checkin_plans p
    where p.circle_id = c.circle_id
      and c.status = 'missed'
      and c.circle_alerted_at is null
      and c.organizer_alerted_at <= p_now - interval '15 minutes'
    returning c.id, c.circle_id, c.scheduled_for, p.timezone
  )
  insert into public.notification_outbox (user_id, title, body, data)
  select m.user_id,
         coalesce(parent.display_name, 'Someone in your circle') || ' hasn''t checked in',
         'Nothing yet from the ' || public.local_time_label(s.scheduled_for, s.timezone)
           || ' check-in. A call might be good.',
         jsonb_build_object('type', 'missed', 'checkin_id', s.id, 'circle_id', s.circle_id)
  from still_missed s
  join public.circles ci on ci.id = s.circle_id
  join public.circle_members m
    on m.circle_id = s.circle_id
   and m.status = 'active'
   and m.role <> 'parent'
   and m.user_id <> ci.organizer_id
  left join public.profiles parent on parent.id = public.circle_parent(s.circle_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The organizer hears when check-ins stop
-- ---------------------------------------------------------------------------

create or replace function public.remove_member(p_circle uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.member_role;
  v_organizer uuid;
  v_name text;
begin
  if p_user = v_uid then
    if public.is_organizer(p_circle) then
      raise exception 'The person who set up the circle cannot leave it.';
    end if;
  elsif not public.is_organizer(p_circle) then
    raise exception 'Only the person who set up this circle can remove people.';
  end if;

  update public.circle_members
  set status = 'removed'
  where circle_id = p_circle and user_id = p_user and status <> 'removed'
  returning role into v_role;

  if not found then
    raise exception 'That person is not in this circle.';
  end if;

  if p_user = v_uid and v_role = 'parent' then
    select organizer_id into v_organizer from public.circles where id = p_circle;
    select display_name into v_name from public.profiles where id = p_user;
    insert into public.notification_outbox (user_id, title, body, data)
    values (
      v_organizer,
      coalesce(v_name, 'The person who checks in') || ' left the circle',
      'Daily check-ins have stopped. You can send them a new code from Invite.',
      jsonb_build_object('type', 'member_left', 'circle_id', p_circle)
    );
  end if;
end;
$$;

-- 8. Deleting the account of the person who checks in.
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
-- 6. The welcome, and subscription details, for active members only
-- ---------------------------------------------------------------------------

create table public.circle_welcomes (
  circle_id uuid primary key references public.circles (id) on delete cascade,
  message text check (message is null or char_length(message) between 1 and 120),
  photo_path text,
  updated_at timestamptz not null default now(),
  constraint circle_welcomes_photo_in_circle
    check (photo_path is null or public.photo_circle(photo_path) is not distinct from circle_id)
);

insert into public.circle_welcomes (circle_id, message, photo_path)
select id, welcome_message, welcome_photo_path
from public.circles
where welcome_message is not null or welcome_photo_path is not null;

-- The old columns stay for now, empty and read-only, so the store build that testers already
-- have (which still asks for them) keeps working until they update. A later migration drops them.
update public.circles
set welcome_message = null, welcome_photo_path = null
where welcome_message is not null or welcome_photo_path is not null;
revoke update (welcome_message, welcome_photo_path) on public.circles from authenticated;

alter table public.circle_welcomes enable row level security;
revoke all on public.circle_welcomes from anon, authenticated;
grant select, delete on public.circle_welcomes to authenticated;
grant insert (circle_id, message, photo_path) on public.circle_welcomes to authenticated;
-- circle_id too, because an upsert from the app sets every column it sends.
grant update (circle_id, message, photo_path, updated_at) on public.circle_welcomes to authenticated;

create policy "Active members see the welcome"
  on public.circle_welcomes for select to authenticated
  using (public.is_active_member(circle_id));

create policy "Organizer adds the welcome"
  on public.circle_welcomes for insert to authenticated
  with check (public.is_organizer(circle_id));

create policy "Organizer edits the welcome"
  on public.circle_welcomes for update to authenticated
  using (public.is_organizer(circle_id))
  with check (public.is_organizer(circle_id));

create policy "Organizer removes the welcome"
  on public.circle_welcomes for delete to authenticated
  using (public.is_organizer(circle_id));

drop policy "Members see their circle's access" on public.circle_access;
create policy "Members see their circle's access"
  on public.circle_access for select to authenticated
  using (public.is_active_member(circle_id));

-- ---------------------------------------------------------------------------
-- 7. Phone numbers like (612) 555-0134
-- ---------------------------------------------------------------------------

alter table public.checkin_plans drop constraint checkin_plans_call_phone_check;
alter table public.checkin_plans
  add constraint checkin_plans_call_phone_check
    check (call_phone is null or call_phone ~ '^\+?\(?[0-9][0-9 ().-]{6,22}$');
