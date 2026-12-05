-- Monk lock server tables. Only the edge function (service role) reads or writes them:
-- RLS is on and there are no policies, so the anon and authenticated roles see nothing.
-- Applied 2026-12-05 to the "AI Stuff" project (project ref in .live/server.json).

create table if not exists monk_devices (
  id text primary key,
  secret_hash text not null,
  created_at bigint not null,
  last_seen bigint,
  lockout_until bigint,
  silent_mailed boolean not null default false
);

create table if not exists monk_locks (
  id text primary key,
  device_id text not null references monk_devices(id),
  status text not null check (status in ('active', 'unlocked', 'ended_soft')),
  title text not null,
  started_at bigint not null,
  planned_min int not null,
  added_min int not null default 0,
  ends_at bigint not null,
  ended_at bigint,
  sites text[] not null default '{}',
  topics text[] not null default '{}',
  apps text[] not null default '{}',
  soft_began_at bigint,
  seq bigserial         -- tie-break when two locks start in the same millisecond
);
create index if not exists monk_locks_device on monk_locks (device_id, started_at desc, seq desc);

create table if not exists monk_codes (
  lock_id text primary key references monk_locks(id),
  hash text not null,          -- HMAC-SHA256(pepper, code). The code itself is never stored.
  tries int not null default 0,
  used_at bigint
);

create table if not exists monk_events (
  id bigserial primary key,
  device_id text not null,
  at bigint not null,
  kind text not null,
  detail text not null default '',
  told boolean not null default false
);
create index if not exists monk_events_device on monk_events (device_id, at desc);

create table if not exists monk_allow_requests (
  id text primary key,
  device_id text not null references monk_devices(id),
  domain text not null,
  token_hash text not null unique,
  requested_at bigint not null,
  approved_at bigint
);

create table if not exists monk_meta (key text primary key, value text);

-- Server settings (pepper, signing key, partner email, mail web app URL...). Read by the edge function only.
create table if not exists monk_config (key text primary key, value text not null);

-- Mail that could not go out yet (no mail URL set, or the send failed). After a send the text is blanked.
create table if not exists monk_outbox (
  id bigserial primary key,
  at bigint not null,
  to_addr text not null,
  subject text not null,
  body text not null default '',
  sent_at bigint,
  error text
);
alter table monk_config enable row level security;
alter table monk_outbox enable row level security;

alter table monk_devices enable row level security;
alter table monk_locks enable row level security;
alter table monk_codes enable row level security;
alter table monk_events enable row level security;
alter table monk_allow_requests enable row level security;
alter table monk_meta enable row level security;

-- A lock can only get longer: the database refuses an earlier end time, even from the dashboard.
create or replace function monk_lock_only_grows() returns trigger language plpgsql as $$
begin
  if new.ends_at < old.ends_at then
    raise exception 'Monk: a lock can only get longer';
  end if;
  if new.started_at <> old.started_at then
    raise exception 'Monk: the start time cannot change';
  end if;
  return new;
end $$;
drop trigger if exists monk_lock_only_grows on monk_locks;
create trigger monk_lock_only_grows before update on monk_locks for each row execute function monk_lock_only_grows();

-- The log is append-only.
create or replace function monk_events_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'Monk: the log cannot be changed';
end $$;
drop trigger if exists monk_events_append_only on monk_events;
create trigger monk_events_append_only before update or delete on monk_events for each row execute function monk_events_append_only();

-- Silence alarm: applied as migration "monk_silence_cron" (pg_net + cron job monk-silence, reads cron_secret from monk_config). Old template:
-- select cron.schedule('monk-silence', '*/15 * * * *', $$
--   select net.http_post(
--     url := 'https://<project-ref>.supabase.co/functions/v1/monk/cron/silence',
--     headers := jsonb_build_object('x-cron-secret', '<MONK_CRON_SECRET>', 'content-type', 'application/json'),
--     body := '{}'::jsonb);
-- $$);
