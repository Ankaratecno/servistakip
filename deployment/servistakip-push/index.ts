// Harici Supabase Edge Function: Lovable uygulama sunucusuna yüklenmez.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { z } from "npm:zod@4";
import {
  approachEligible,
  attendanceTarget,
  approachBody,
  departureAllowed,
  departureBody,
  reminderAllowed,
  sendEventKey,
  tomorrowTurkey,
  travelAvgKmh,
  travelPlausible,
  turkeyDate,
} from "./rules.ts";
const origins = [
  "https://ankaratecno.github.io",
  "https://tanerbaysal.liveblog365.com",
  "https://servistakip.liveblog365.com",
];
const sites = [
  "https://ankaratecno.github.io/servistakip/",
  "https://tanerbaysal.liveblog365.com/",
  "https://servistakip.liveblog365.com/",
];
const text = z.string().min(1).max(160);
const tokenSchema = z.string().min(64).max(128);
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("config") }),
  z.object({
    action: z.literal("subscribe"),
    token: tokenSchema,
    stopId: text,
    stopName: text,
    riderName: z.string().max(100),
    siteUrl: z.enum(sites as [string, ...string[]]),
    subscription: z.object({
      endpoint: z.url().max(2000),
      keys: z.object({
        p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/),
        auth: z.string().regex(/^[A-Za-z0-9_-]{20,30}$/),
      }),
    }),
  }),
  z.object({
    action: z.literal("attendance"),
    token: tokenSchema,
    status: z.enum(["coming", "skip"]),
    // Eski sayfalar tarih yollar; hangi servise sayılacağına sunucu karar verir.
    rideDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  }),
  z.object({ action: z.literal("disable"), token: tokenSchema }),
  z.object({ action: z.literal("authorize") }),
  z.object({ action: z.literal("attendance-list") }),
  // Herkese açık: yalnız durak arası ortalamalar döner, kişisel veri içermez.
  z.object({ action: z.literal("travel-stats") }),
  z.object({
    action: z.literal("travel-record"),
    tripId: z.uuid(),
    fromStopId: text,
    toStopId: text,
    seconds: z.number().finite().min(1).max(86400),
    distanceM: z.number().finite().min(0).max(1000000),
  }),
  z.object({
    action: z.literal("nightly"),
    period: z.enum(["morning", "evening"]).optional(),
  }),
  z.object({
    action: z.literal("send"),
    kind: z.enum(["departure", "approach"]),
    tripId: z.uuid(),
    stopId: text.optional(),
    seconds: z.number().finite().min(0).max(86400).optional(),
  }),
]);
async function hash(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
}
function trustedEndpoint(value: string) {
  const url = new URL(value);
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    (!url.port || url.port === "443") &&
    (["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(
      url.hostname,
    ) ||
      url.hostname.endsWith(".notify.windows.com"))
  );
}
Deno.serve(async (request) => {
  const origin = request.headers.get("origin") ?? "";
  const cors = {
    ...(origins.includes(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
    "Cache-Control": "no-store",
  };
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
  if (origin && !origins.includes(origin))
    return reply({ error: "Bu siteye izin verilmedi." }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return reply({ error: "POST gerekiyor." }, 405);
  try {
    const raw = await request.text();
    if (raw.length > 12000) return reply({ error: "İstek çok büyük." }, 413);
    const parsed = inputSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return reply({ error: "Geçersiz istek." }, 400);
    const data = parsed.data;
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    if (data.action === "config")
      return publicKey
        ? reply({ publicKey })
        : reply({ error: "VAPID kurulumu tamamlanmadı." }, 503);
    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const now = new Date();
    if (data.action === "travel-stats") {
      const result = await db.rpc("servis_travel_stats");
      if (result.error) throw result.error;
      return reply({ stats: result.data ?? [] });
    }
    // Sahiplik anahtarı sadece yolcunun kendi aboneliğine erişim verir.
    if (data.action === "subscribe" || data.action === "attendance" || data.action === "disable") {
      const ownerHash = await hash(data.token);
      const { data: existing, error } = await db
        .from("push_subscriptions")
        .select("id,active")
        .eq("owner_hash", ownerHash)
        .maybeSingle();
      if (error) throw error;
      if (data.action === "subscribe") {
        if (!trustedEndpoint(data.subscription.endpoint))
          return reply({ error: "Push sağlayıcısı desteklenmiyor." }, 400);
        const row = {
          endpoint: data.subscription.endpoint,
          p256dh: data.subscription.keys.p256dh,
          auth: data.subscription.keys.auth,
          owner_hash: ownerHash,
          stop_id: data.stopId,
          stop_name: data.stopName,
          rider_name: data.riderName,
          site_url: data.siteUrl,
          origin,
          active: true,
          updated_at: now.toISOString(),
        };
        const result = existing
          ? await db.from("push_subscriptions").update(row).eq("id", existing.id)
          : await db.from("push_subscriptions").insert(row);
        if (result.error?.code === "23505")
          return reply(
            {
              error: "Bu abonelik başka bir kayda bağlı. Site bildirimini sıfırlayıp yeniden açın.",
            },
            409,
          );
        if (result.error) throw result.error;
        return reply({ ok: true });
      }
      if (!existing) return reply({ error: "Önce servis bildirimlerini açın." }, 404);
      if (data.action === "disable") {
        const result = await db
          .from("push_subscriptions")
          .update({ active: false })
          .eq("id", existing.id);
        if (result.error) throw result.error;
        return reply({ ok: true });
      }
      if (!existing.active) return reply({ error: "Önce servis bildirimlerini açın." }, 404);
      const target = attendanceTarget(now);
      const result = await db.from("ride_attendance").upsert(
        {
          subscription_id: existing.id,
          ride_date: target.rideDate,
          period: target.period,
          status: data.status,
        },
        { onConflict: "subscription_id,ride_date,period" },
      );
      if (result.error) throw result.error;
      return reply({ ok: true, rideDate: target.rideDate, period: target.period });
    }
    if (data.action === "nightly") {
      const secret = Deno.env.get("PUSH_CRON_SECRET");
      if (
        !secret ||
        (await hash(request.headers.get("x-cron-secret") ?? "")) !== (await hash(secret))
      )
        return reply({ error: "Yetkisiz zamanlayıcı." }, 401);
      if (!reminderAllowed(now, data.period ?? "morning")) return reply({ sent: 0 });
    } else {
      const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      const caller = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        {
          global: { headers: { Authorization: `Bearer ${bearer}` } },
          auth: { persistSession: false },
        },
      );
      const { data: identity, error } = await caller.auth.getUser(bearer);
      if (error || !identity.user)
        return reply({ error: "Bildirim hesabına giriş gerekiyor." }, 401);
      const role = await caller
        .from("push_driver_roles")
        .select("user_id")
        .eq("user_id", identity.user.id)
        .maybeSingle();
      if (role.error) throw role.error;
      if (!role.data) return reply({ error: "Bu hesabın bildirim gönderme yetkisi yok." }, 403);
      if (data.action === "authorize") return reply({ ok: true });
      if (data.action === "travel-record") {
        const seconds = Math.round(data.seconds);
        const distanceM = Math.round(data.distanceM);
        if (data.fromStopId === data.toStopId || !travelPlausible(seconds, distanceM))
          return reply({ error: "Durak geçişi öğrenmeye uygun değil." }, 400);
        // Aynı seferde aynı durak arası yalnız bir kez sayılır.
        const result = await db.from("durak_gecisleri").upsert(
          {
            trip_id: data.tripId,
            ride_date: turkeyDate(now),
            from_stop: data.fromStopId,
            to_stop: data.toStopId,
            seconds,
            distance_m: distanceM,
            avg_kmh: travelAvgKmh(seconds, distanceM),
          },
          { onConflict: "trip_id,from_stop,to_stop", ignoreDuplicates: true },
        );
        if (result.error) throw result.error;
        return reply({ ok: true });
      }
      if (data.action === "attendance-list") {
        const result = await db
          .from("ride_attendance")
          .select("status,ride_date,period,push_subscriptions(stop_id,stop_name,rider_name)")
          .gte("ride_date", turkeyDate(now))
          .order("ride_date")
          .limit(500);
        if (result.error) throw result.error;
        // Kişisel abonelik anahtarları hiçbir zaman tarayıcıya dönmez.
        return reply({
          attendance: result.data.map((r) => {
            const sub = (
              Array.isArray(r.push_subscriptions) ? r.push_subscriptions[0] : r.push_subscriptions
            ) as {
              stop_id?: string | null;
              stop_name?: string | null;
              rider_name?: string | null;
            } | null;
            const who = sub?.rider_name?.trim();
            return {
              status: r.status,
              // Şoför ekranı "durağı atla" önerisini bu alanlardan hesaplar.
              stop_id: sub?.stop_id ?? null,
              ride_date: r.ride_date,
              period: r.period,
              stop_name: `${r.ride_date} ${r.period === "evening" ? "akşam" : "sabah"} · ${sub?.stop_name ?? "Durak seçilmedi"}${who ? ` · ${who}` : ""}`,
            };
          }),
        });
      }
    }
    if (data.action !== "send" && data.action !== "nightly")
      return reply({ error: "Geçersiz işlem." }, 400);
    if (data.action === "send" && (!data.stopId || data.seconds === undefined))
      return reply(
        { error: "Hareket ve yaklaşma bildirimleri için durak ve kalan süre gerekiyor." },
        400,
      );
    if (
      data.action === "send" &&
      data.kind === "approach" &&
      (!data.stopId || data.seconds === undefined || !approachEligible(data.seconds))
    )
      return reply({ error: "Yaklaşma için geçerli durak ve 5 dakika altı süre gerekiyor." }, 400);
    // Hafta sonu şoför test yapsa da yolculara kalkış bildirimi gitmez.
    if (data.action === "send" && data.kind === "departure" && !departureAllowed(now))
      return reply({ sent: 0, skipped: "weekend" });
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const subject = Deno.env.get("VAPID_SUBJECT");
    if (!publicKey || !privateKey || !subject)
      return reply({ error: "VAPID gizli ayarları tamamlanmadı." }, 503);
    webpush.setVapidDetails(subject, publicKey, privateKey);
    const evening = data.action === "nightly" && data.period === "evening";
    const eventKey =
      data.action === "nightly"
        ? evening
          ? `evening:${turkeyDate(now)}`
          : `night:${tomorrowTurkey(now)}`
        : sendEventKey(now, data.kind, data.tripId, data.stopId!);
    let sent = 0,
      failed = 0;
    const deadline = Date.now() + 20000;
    // Sınırlı, sayfalı gönderim; aynı olay/cihaz için atomik kayıt tekrarları önler.
    for (let offset = 0; offset < 1000; offset += 100) {
      let query = db
        .from("push_subscriptions")
        .select("id,endpoint,p256dh,auth,stop_name,site_url")
        .eq("active", true)
        .not("owner_hash", "is", null)
        .order("id")
        .range(offset, offset + 99);
      if (data.action === "send") query = query.eq("stop_id", data.stopId!);
      const batch = await query;
      if (batch.error) throw batch.error;
      for (const sub of batch.data) {
        if (Date.now() > deadline)
          return reply(
            {
              error:
                "Gönderim zaman sınırına ulaştı. Aynı olay tekrar gönderilebilir; teslim edilen cihazlar atlanır.",
            },
            503,
          );
        const claim = await db
          .from("push_deliveries")
          .insert({ event_key: eventKey, subscription_id: sub.id });
        if (claim.error?.code === "23505") continue;
        if (claim.error) throw claim.error;
        const url = sites.includes(sub.site_url) ? sub.site_url : sites[0];
        const payload =
          data.action === "nightly"
            ? {
                title: evening ? "Akşam serviste misiniz?" : "Sabah serviste misiniz?",
                body: evening
                  ? "Bugün 18:00 servisi için aşağıdaki butondan cevap verin."
                  : "Yarın sabah için aşağıdaki butondan cevap verin.",
                url,
                tag: eventKey,
                attendance: true,
              }
            : data.kind === "departure"
              ? {
                  title: "Servis hareket etti",
                  body: departureBody(sub.stop_name ?? "Seçtiğiniz", data.seconds!),
                  url,
                  tag: eventKey,
                }
              : {
                  title: "Servis durağınıza yaklaşıyor",
                  body: approachBody(sub.stop_name ?? "Durağınız", data.seconds!),
                  url,
                  tag: eventKey,
                };
        try {
          if (!trustedEndpoint(sub.endpoint)) throw new Error("Unsupported push provider");
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload),
            // Urgency: high — kilit ekranına gecikmesiz düşsün.
            { TTL: data.action === "nightly" ? 3600 : 120, timeout: 5000, urgency: "high" },
          );
          sent++;
        } catch (error: unknown) {
          failed++;
          if (
            [404, 410].includes(
              error && typeof error === "object" && "statusCode" in error
                ? Number(error.statusCode)
                : 0,
            )
          )
            await db.from("push_subscriptions").update({ active: false }).eq("id", sub.id);
          // Başarısız teslimat tekrar denenebilir; sağlayıcı hataları/anahtarları loglanmaz.
          await db
            .from("push_deliveries")
            .delete()
            .eq("event_key", eventKey)
            .eq("subscription_id", sub.id);
        }
      }
      if (batch.data.length < 100) break;
    }
    await db
      .from("push_deliveries")
      .delete()
      .lt("created_at", new Date(now.getTime() - 14 * 86400000).toISOString());
    return failed
      ? reply(
          {
            error: `${sent} cihaza gönderildi, ${failed} teslimat başarısız. Sonraki konum güncellemesinde tekrar denenir.`,
            sent,
            failed,
          },
          503,
        )
      : reply({ sent, failed });
  } catch {
    return reply(
      {
        error:
          "Bildirim hizmeti işlemi tamamlayamadı. Supabase kurulumu ve günlüklerini kontrol edin.",
      },
      500,
    );
  }
});
