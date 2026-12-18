# Servis Takip — kendi Supabase hesabınızla Web Push

Lovable Cloud gerekmez. Kod hazırlanmıştır; Supabase işlevi ve anahtarlar kurulmadan bildirim gitmez. GitHub ve Liveblog abonelikleri ayrıdır; her sitede izin ayrı alınır. Aynı kişi iki sitede izin verirse iki bildirim alabilir. Yoklama şu an cihaz aboneliğine göre tutulur, tekil kişi hesabına göre değil.

## 1. Önce güvenli SQL

Supabase SQL Editor'de `web-push.sql` dosyasının tamamını çalıştırın. Önceki açık okuma/güncelleme izinleri kaldırılır; mevcut veriler silinmez. Yeni kayıtlar yalnızca sunucu üzerinden, yolcunun kendi cihazına ait sahiplik anahtarıyla güncellenir. Eski anonim kayıtların yeni güvenli yapıya geçmesi için yolcular bildirimleri yeniden açmalıdır.

## 2. Yeni VAPID anahtarları — bilgisayar terminali gerekmiyor

`vapid-olustur.html` dosyasını bilgisayarınızda Chrome/Edge ile açın, “Yeni anahtar çifti oluştur” düğmesine basın. Dosya internete istek göndermez; anahtarlar sizin tarayıcınızda üretilir. Önceki sohbette görünen gizli anahtarı KULLANMAYIN.

Supabase → Edge Functions → Secrets bölümüne şunları ayrı ayrı ekleyin:

- `VAPID_PUBLIC_KEY`: dosyadaki açık anahtar
- `VAPID_PRIVATE_KEY`: dosyadaki gizli anahtar
- `VAPID_SUBJECT`: size ait gerçek iletişim adresi, `mailto:` ile başlayacak
- `PUSH_CRON_SECRET`: zamanlayıcı ile işlevin ortak gizli değeri (aşağıdaki güvenli kurulum tamamlanana kadar gece işi açılmamalı)

Gizli değerleri sohbete, GitHub'a veya ZIP içindeki kaynak koda koymayın. `SUPABASE_URL`, `SUPABASE_ANON_KEY` ve `SUPABASE_SERVICE_ROLE_KEY`, harici Supabase Edge Function ortamının kendi ayarlarıdır; tarayıcıya taşınmaz.

## 3. Bildirim gönderici işlev

Supabase Edge Functions bölümünden `servistakip-push` isimli işlev oluşturun. `servistakip-push/index.ts` ve `servistakip-push/rules.ts` dosyalarını aynı işlevin içinde, aynı klasöre koyun. Editörünüz çoklu dosya yükleme sunmuyorsa bu aşamada ekran görüntüsünü paylaşın; terminal zorunluymuş gibi devam etmeyin.

Bu işlev için platformun “Verify JWT / Enforce JWT” kontrolü kapalı olmalıdır: yolcu aboneliği ve zamanlayıcı JWT kullanmaz. Bu, gönderimi herkese açmaz: işlevin kendisi yolcu sahiplik anahtarını, şoförün gerçek Supabase oturumunu ve korunan yetki kaydını kontrol eder. `sb_publishable_...` açık anahtarı bir oturum JWT'si değildir.

## 4. Şoför bildirim hesabı

Supabase Authentication → Users bölümünde kendi e-posta adresinizle bir kullanıcı oluşturun. Şifresini burada veya kaynak kodda paylaşmayın. Kullanıcı oluşturma/giriş ayarlarının ekranı farklıysa ekran görüntüsü üzerinden ilerleyin.

Kullanıcının UID değerini kopyalayın. SQL Editor'de aşağıdaki örnekteki `KULLANICI-UUID` yerine bu UID'yi koyarak çalıştırın:

```sql
insert into public.push_driver_roles (user_id)
values ('KULLANICI-UUID'::uuid)
on conflict (user_id) do nothing;
```

Şoför ekranındaki Rota sekmesinde “Bildirim Hesabına Giriş” alanından bu e-posta ve şifreyle giriş yapın. Mevcut şoför ekranı şifresi bildirim göndermeye yetmez; o ekranın önceki davranışı değiştirilmedi.

Yayın başlangıcında her durağın ilk geçerli süre hesabı gelince, yalnızca o durağın yolcularına “Servis hareket etti; durağınıza yaklaşık X dakika kaldı” bildirimi yollar. Süre henüz hesaplanmadıysa uydurma süre göndermez, hesaplamayı bekler; etkin ve henüz geçilmemiş duraklar için 5 dakika veya altındaki kalan süre yaklaşma bildirimi yollar. Aynı yayın olayı ve cihaz için başarılı teslimat tekrarlanmaz. Hesap oturumu yalnızca bellekte tutulur; sayfa yenilenince yeniden giriş gerekir. “Servis hareket etti” bildirimi yalnızca hafta içi (pazartesi–cuma) ve her durağın yolcusuna günde yalnızca bir kez gider; yayın kopsa, sayfa yenilense veya yeni yayın kimliği oluşsa da tekrarlanmaz. Bildirimler `Urgency: high` ile gönderilir. Oturum süresi dolarsa yeniden giriş gerekir.

## 5. Gece 22:00 zamanlaması

Şu an hazırlanan kural: pazar–perşembe gecesi Türkiye saati 22:00. Cuma/cumartesi gecesi göndermez. Sorunun cevabı ertesi sabahın tarihine kaydolur. Eğer istisna servis sabahlarına aitse bu dosyayı çalıştırmadan önce kuralı değiştirmeliyiz.

Gizli zamanlayıcı değeri iki yerde aynı olmalı: Supabase Vault'ta `servistakip_cron_secret`, Edge Functions Secrets'ta `PUSH_CRON_SECRET`. Değeri güvenli giriş alanlarıyla belirleyin; sohbete göndermeyin. Bu ortak gizli değerin güvenli oluşturulması/aktarılması tamamlanmadan Cron'u açmayın.

Supabase Cron (`pg_cron`), `pg_net` ve Vault kullanılabilir durumdayken `web-push-cron.sql` çalıştırılır. İlk gerçek gece teslimatı ve Cron günlükleri ayrıca kontrol edilmelidir. Supabase ücretsiz plan kota, duraklatma ve işlev süre sınırlarına tabidir; kesintisiz/gecikmesiz teslimat garantisi yoktur. Gönderici küçük servis grupları içindir; büyük kitleler için kuyruk gerekir.

Bildirim düğmelerinin bütün telefonlarda çalışması garanti olmadığından yoklama bildirimine dokununca site açılır; “Servisteyim / Gelmeyeceğim” cevabı sitede verilir. Yoklama otomatik durak atlamaz; şoför listeden görüp karar verir.

## 6. İki site

GitHub Pages için mevcut işlem `PAGES_BASE=/servistakip/` ile çalışır. Liveblog sitesi için statik çıktı kök dizin (`PAGES_BASE=/`) ile ayrı hazırlanmalı ve çıkan dosyalar HTTPS etkin web köküne yüklenmelidir. GitHub'ın alt klasör için oluşturulmuş çıktısını Liveblog köküne olduğu gibi koymayın.

Liveblog henüz kurulmadığı için HTTPS, JavaScript MIME türü, `sw.js` erişimi ve sunucu yönlendirmeleri doğrulanmadı. Bu dosya adresi gerçek JavaScript döndürmeli, reklam/koruma/giriş sayfası döndürmemeli. `/driver` gibi sayfaların yenilenmesi için SPA yönlendirmesi ayrıca gerekebilir.

## 7. Gerçek telefon testi

1. Her yayın adresinde Servis sekmesindeki alt kartta durağınızı seçin ve zil düğmesine basın.
2. Durak değiştirince kaydı aynı düğmeyle yenileyin.
3. iPhone/iPad'de Web Push için iOS/iPadOS 16.4 veya sonrası ve ana ekrana eklenmiş web uygulamasından kullanım gerekir; tarayıcı/donanım desteği kontrol edilmelidir.
4. Bildirim hesabıyla giriş yapıp yayını başlatın; telefonu kilitliyken hareket bildirimini kontrol edin.
5. Durak yaklaşma bildirimi, tıklayınca doğru sitenin açılması ve gece yoklaması cevaplarının şoför ekranında görünmesi ayrı ayrı denenmelidir.
6. Bildirim iznini reddetme, bildirim kapatma, durak değiştirme ve süresi dolan abonelikleri de kontrol edin.

Lovable önizlemesinde gerçek Push aboneliği yapılmaz. Arayüz ve zaman/süre kuralları test edildi; harici Supabase kurulumu ile gerçek telefon teslimatı henüz doğrulanmadı.

## 8. Gerçek durak süresi öğrenimi

Supabase SQL Editor'de `durak-ogrenme.sql` dosyasının tamamını çalıştırın (tekrar çalıştırmak zararsızdır, kayıt silmez). Ardından `servistakip-push` işlevini güncel `index.ts` ve `rules.ts` dosyalarıyla yeniden yayınlayın.

Şoför seferdeyken her durağa 50 metre yaklaştığında (GPS doğruluğu 35 metreden iyi ve art arda 2 iyi konum) önceki duraktan geçen süre, mesafe ve ortalama hız `durak_gecisleri` tablosuna yazılır. Tabloya yalnız işlev erişir. Yolcu ekranındaki kalan süre, durak araları için son 5 günün gerçek ortalamasını kullanır; henüz kayıt olmayan durak aralarında eskisi gibi harita tahmini kalır.

## Şoför ekranındaki "Durağı ve Deturu Atla" uyarısı

Bildirimden verilen "Gelmeyeceğim" cevaplarının şoför ekranında uyarı olarak çıkması için
`servistakip-push/index.ts` dosyasının güncel hali yeniden yüklenmelidir (yoklama listesi artık
durak kimliğini de döndürür). Yüklenmezse yalnızca yolcunun uygulama açıkken verdiği cevaplar görünür.
