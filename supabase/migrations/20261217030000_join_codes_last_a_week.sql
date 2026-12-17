-- Join codes last a week instead of a day. A day was too short: the person
-- who checks in often installs the app a few days after the invite arrives.
-- Each code still works once, and guessing is still limited per person.
-- Codes already handed out keep the expiry they were given.

alter table public.invites
  alter column expires_at set default now() + interval '7 days';
