-- DailyPulse: emails when a subscription starts, changes, or ends.
--
-- The revenuecat-webhook function now emails the organizer (whoever pays)
-- when RevenueCat reports one of these events:
--   welcome       first purchase
--   plan_change   a switch to another plan
--   cancellation  they turned off renewal in the store
--   billing_issue the store couldn't charge them
--   expiration    the paid period ended and the circle paused
-- Apple and Google already send a receipt for every charge, so DailyPulse
-- doesn't. Each email is recorded here under RevenueCat's event id, so a
-- retried event can't send it twice.

alter table public.subscription_notices drop constraint subscription_notices_kind_check;
alter table public.subscription_notices
  add constraint subscription_notices_kind_check
  check (kind in ('annual', 'price_change', 'welcome', 'plan_change', 'cancellation', 'billing_issue', 'expiration'));
