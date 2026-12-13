-- AKŞAM SERVİSİ KURULUMU — Supabase SQL Editor'e tamamını yapıştırıp çalıştırın.
-- Sıra önemli: 1) bu dosyayı çalıştırın, 2) hemen ardından servistakip-push işlevine
-- yeni index.ts ve rules.ts dosyalarını yükleyin. Aradaki sürede yoklama kaydı çalışmaz.
-- Mevcut verileri silmez. Gizli değer içermez.

-- 1) Yoklama artık sabah ve akşam servisi için ayrı tutulur.
begin;
alter table public.ride_attendance add column if not exists period text not null default 'morning';
alter table public.ride_attendance drop constraint if exists ride_attendance_period_check;
alter table public.ride_attendance
  add constraint ride_attendance_period_check check (period in ('morning', 'evening'));
-- Eski "bir abonelik + bir gün" tekillik kuralını kaldır (adı ne olursa olsun).
do $$ declare c record; begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.ride_attendance'::regclass
      and con.contype = 'u'
      and (
        select array_agg(att.attname::text order by att.attname::text)
        from unnest(con.conkey) as k(attnum)
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
      ) = array['ride_date', 'subscription_id']
  loop
    execute format('alter table public.ride_attendance drop constraint %I', c.conname);
  end loop;
  for c in
    select i.indexrelid::regclass::text as idx
    from pg_index i
    where i.indrelid = 'public.ride_attendance'::regclass
      and i.indisunique and not i.indisprimary
      and (
        select array_agg(att.attname::text order by att.attname::text)
        from unnest(i.indkey::int2[]) as k(attnum)
        join pg_attribute att on att.attrelid = i.indrelid and att.attnum = k.attnum
      ) = array['ride_date', 'subscription_id']
  loop
    execute format('drop index %s', c.idx);
  end loop;
end $$;
create unique index if not exists ride_attendance_unique_period
  on public.ride_attendance (subscription_id, ride_date, period);
commit;

-- 2) Zamanlayıcılar. Supabase saatleri UTC'dir; Türkiye UTC+3.
--    Gece 22:00 TR = 19:00 UTC (pazar–perşembe gecesi → ertesi sabahın servisi)
--    Akşam 17:00 TR = 14:00 UTC (pazartesi–cuma → aynı günün 18:00 servisi)
select cron.unschedule(jobid) from cron.job
  where jobname in ('servistakip-nightly', 'servistakip-evening');

select cron.schedule(
  'servistakip-nightly',
  '0 19 * * 0-4',
  $job$
  select net.http_post(
    url := 'https://ubhmmzonjbwvgwgojldj.supabase.co/functions/v1/servistakip-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'servistakip_cron_secret' limit 1)
    ),
    body := '{"action":"nightly","period":"morning"}'::jsonb
  );
  $job$
);

select cron.schedule(
  'servistakip-evening',
  '0 14 * * 1-5',
  $job$
  select net.http_post(
    url := 'https://ubhmmzonjbwvgwgojldj.supabase.co/functions/v1/servistakip-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'servistakip_cron_secret' limit 1)
    ),
    body := '{"action":"nightly","period":"evening"}'::jsonb
  );
  $job$
);
