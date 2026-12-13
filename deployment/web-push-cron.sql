-- Önce Supabase Cron (pg_cron), pg_net ve Vault etkinleştirilmeli.
-- Vault'ta servistakip_cron_secret adlı gizli kayıt oluşturun.
-- Aynı değeri Edge Functions Secrets'ta PUSH_CRON_SECRET olarak saklayın.
-- Bu SQL gizli değeri içermez. Türkiye 22:00 = UTC 19:00.
select cron.unschedule(jobid) from cron.job where jobname = 'servistakip-nightly';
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

-- Akşam servisi: pazartesi–cuma Türkiye 17:00 = UTC 14:00, "Bugün 18:00 servisinde misiniz?"
-- Önce aksam-servisi.sql içindeki tablo değişikliği ve yeni işlev dosyaları yüklenmiş olmalı.
select cron.unschedule(jobid) from cron.job where jobname = 'servistakip-evening';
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
