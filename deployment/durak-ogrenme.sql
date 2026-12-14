-- Gerçek durak süresi ve ortalama hız öğrenimi.
-- Tekrar tekrar çalıştırılabilir; mevcut kayıtları silmez.
begin;

create table if not exists public.durak_gecisleri (
  id bigint generated always as identity primary key,
  trip_id uuid not null,
  ride_date date not null,
  from_stop text not null,
  to_stop text not null,
  -- Önceki durağa varıştan bu durağa varışa kadar geçen süre (bekleme dahil).
  seconds integer not null check (seconds between 20 and 7200),
  distance_m integer not null check (distance_m between 50 and 200000),
  avg_kmh numeric(5,1) not null check (avg_kmh between 0 and 130),
  created_at timestamptz not null default now()
);
create unique index if not exists durak_gecisleri_sefer_tek
  on public.durak_gecisleri(trip_id, from_stop, to_stop);
create index if not exists durak_gecisleri_cift_gun
  on public.durak_gecisleri(from_stop, to_stop, ride_date desc);

-- RLS açık ve politika yok: yalnız service_role (Edge Function) okur/yazar.
alter table public.durak_gecisleri enable row level security;
revoke all on public.durak_gecisleri from public, anon, authenticated;
grant select, insert, update, delete on public.durak_gecisleri to service_role;
do $$ declare p record; begin
  for p in select policyname from pg_policies
           where schemaname = 'public' and tablename = 'durak_gecisleri' loop
    execute format('drop policy %I on public.durak_gecisleri', p.policyname);
  end loop;
end $$;

-- Her durak arası için: son 60 gün içindeki seferlerden, kayıt bulunan son 5 günün
-- günlük ortalamalarının ortalaması.
create or replace function public.servis_travel_stats()
returns table (
  from_stop text,
  to_stop text,
  seconds integer,
  distance_m integer,
  avg_kmh numeric,
  days integer
)
language sql
stable
security invoker
set search_path = public
as $$
  with gunluk as (
    select g.from_stop, g.to_stop, g.ride_date,
           avg(g.seconds) as seconds,
           avg(g.distance_m) as distance_m,
           avg(g.avg_kmh) as avg_kmh
    from public.durak_gecisleri g
    where g.ride_date >= current_date - 60
    group by g.from_stop, g.to_stop, g.ride_date
  ),
  sirali as (
    select gunluk.*,
           row_number() over (
             partition by gunluk.from_stop, gunluk.to_stop
             order by gunluk.ride_date desc
           ) as sira
    from gunluk
  )
  select s.from_stop,
         s.to_stop,
         round(avg(s.seconds))::integer,
         round(avg(s.distance_m))::integer,
         round(avg(s.avg_kmh), 1),
         count(*)::integer
  from sirali s
  where s.sira <= 5
  group by s.from_stop, s.to_stop
$$;
revoke all on function public.servis_travel_stats() from public, anon, authenticated;
grant execute on function public.servis_travel_stats() to service_role;

commit;
