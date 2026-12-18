-- Feedback and help messages sent from the app's "Send feedback or get help"
-- page. The send-feedback server function saves each message here and then
-- emails it to Condor's support inbox, so the inbox address never ships in
-- the app. A message stays here even if the email fails, so nothing is lost.
--
-- The app can't read or write this table. Only the server function can, and
-- it saves through save_support_message so the limits below always apply.

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  -- Deleted with the account, as the Privacy Policy says.
  user_id uuid not null references auth.users (id) on delete cascade,
  message text not null check (char_length(message) between 1 and 2000),
  -- What the server function attached: name, sign-in email, circle, role,
  -- app version and phone model.
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  emailed_at timestamptz,
  email_error text
);

create index support_messages_user_recent on public.support_messages (user_id, created_at desc);
create index support_messages_recent on public.support_messages (created_at desc);

alter table public.support_messages enable row level security;
-- No policies: people in the app can't see anyone's messages, their own included.
revoke all on public.support_messages from anon, authenticated;
grant select, insert, update, delete on public.support_messages to service_role;
-- The server function reads the sender's name and circle to attach them.
grant select on public.profiles, public.circle_members to service_role;

-- Saves one message after checking the limits. Called by the server function
-- with the signed-in person's id, never by the app.
create function public.save_support_message(p_user uuid, p_message text, p_details jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message text := btrim(coalesce(p_message, ''));
  v_id uuid;
begin
  if v_message = '' then
    raise exception 'Write a message first.';
  end if;
  if char_length(v_message) > 2000 then
    raise exception 'Keep your message under 2,000 characters.';
  end if;
  if (
    select count(*) from public.support_messages
    where user_id = p_user and created_at > now() - interval '10 minutes'
  ) >= 3 then
    raise exception 'You''ve sent a few messages just now. Wait a few minutes and try again.';
  end if;
  if (
    select count(*) from public.support_messages
    where user_id = p_user and created_at > now() - interval '1 day'
  ) >= 10 then
    raise exception 'You''ve sent a lot of messages today. Try again tomorrow.';
  end if;
  -- Accounts from join codes are free to make, so a per-account limit alone
  -- can be sidestepped. A flood from everyone pauses sending for a while.
  if (
    select count(*) from public.support_messages
    where created_at > now() - interval '1 hour'
  ) >= 200 then
    raise exception 'We''re getting a lot of messages right now. Try again in a little while.';
  end if;

  insert into public.support_messages (user_id, message, details)
  values (p_user, v_message, coalesce(p_details, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.save_support_message(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_support_message(uuid, text, jsonb) to service_role;
