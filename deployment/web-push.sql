-- Mevcut verileri silmez; eski geniş erişim politikalarını kaldırır.
begin;
alter table public.push_subscriptions add column if not exists stop_id text;
alter table public.push_subscriptions add column if not exists stop_name text;
alter table public.push_subscriptions add column if not exists rider_name text;
alter table public.push_subscriptions add column if not exists active boolean default true;
alter table public.push_subscriptions add column if not exists updated_at timestamptz default now();
alter table public.push_subscriptions add column if not exists owner_hash text;
alter table public.push_subscriptions add column if not exists site_url text;
create unique index if not exists push_owner_unique on public.push_subscriptions(owner_hash) where owner_hash is not null;
create index if not exists push_active_stop on public.push_subscriptions(stop_id) where active;
create table if not exists public.push_driver_roles (user_id uuid primary key);
create table if not exists public.push_deliveries (
  event_key text not null,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(event_key, subscription_id)
);
create index if not exists push_delivery_subscription on public.push_deliveries(subscription_id);
create index if not exists push_delivery_created on public.push_deliveries(created_at);
create index if not exists attendance_date on public.ride_attendance(ride_date);
-- RLS tek başına yetmez: herkese açık tablo yetkilerini de kaldır.
revoke all on public.push_subscriptions, public.ride_attendance, public.push_driver_roles, public.push_deliveries from anon, authenticated;
grant all on public.push_subscriptions, public.ride_attendance, public.push_driver_roles, public.push_deliveries to service_role;
alter table public.push_subscriptions enable row level security;
alter table public.ride_attendance enable row level security;
alter table public.push_driver_roles enable row level security;
alter table public.push_deliveries enable row level security;
do $$ declare p record; begin
  for p in select schemaname, tablename, policyname from pg_policies where schemaname='public' and tablename in ('push_subscriptions','ride_attendance','push_driver_roles','push_deliveries') loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;
grant select on public.push_driver_roles to authenticated;
create policy "Driver reads own notification role" on public.push_driver_roles for select to authenticated using (user_id = auth.uid());
commit;
