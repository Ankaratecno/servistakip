# Roadmap

- [x] Sürücü gözünde aynı aktif güzergâhı şeritli asfalt yol olarak göster
- [x] Başlangıç değişimi, durak atlama ve haritaya dönüşü test et

- [ ] GitHub Pages statik sürümünü alt klasörde tarayıcıyla test et
- [ ] Enteresan Radyo jingle MP3'ünü üret ve istasyon seçimi/her parça sonuna bağla
- [ ] Yolcu telsizinin şoförde sessiz kalmasını incele ve tarayıcıda doğrula

- [x] Çift taraflı canlı bas-konuş, hışırtı ve dı-lı-lı seslerini ekle
- [x] Mikrofon bırakma, meşgul hat ve bağlantı kapanışlarını test et
- [x] Yolcu ve şoför ekranlarını tarayıcıda doğrula

- [x] Canlı sitedeki aynı kokpit görselini indirip projeye bağla ve sürücü ekranında doğrula
- [x] Orijinal kokpit dosyasını içeren, public/audio klasörü boş kaynak ZIP'ini teslim et

- [x] Şoför Uyarı sekmesini yalnızca yolcu uyarılarına ayır
- [x] Ani fren algılama, kayıt ve yolcu bildirimini kaldır
- [x] Otomatik radyo ve yolcu durak anonslarını koru
- [x] 09:00 saat anonsunu düzelt
- [x] 25 Saat Fırın espri anonsunu kaldır; 2 dakika ve 30 saniye anonslarını koru
- [x] 25 Saat Fırın ve Elektroland 30 saniye anons metinlerini güncelle
- [x] Şoför ve yolcu haritasında plakaya dokununca şoför bilgi kartını göster
- [x] Haritayı yolcu ve şoför için 2.5D (eğik, yöne dönen, 3D binalı) görünüme çevir
- [x] Garaj şifreden sonra açılıyor, şoför panelindeki "Garaj" düğmesiyle yeniden açılıyor
- [x] Seçilen araç yolcu haritasında da görünüyor
- [x] Durak kartlarında geçilen durak düşüyor, sıradaki öne geliyor (yolcu + şoför)
- [ ] Araç tasarımının kullanıcı onayı (garajda bakılacak)
- [ ] Geçilen durakların 4 saat sonra sıfırlanması onayı
- [x] Yeni durak listesi ve adları, otomatik rota atlama, sade 2 sütunlu şoför rota sekmesi

## Web Push (harici Supabase)
- [x] İki site için yolcu aboneliği ve yoklama ekranı
- [x] Güvenli gönderim, durak ETA ve gece zamanlama kodları/testleri
- [x] İlk hareket bildiriminde durak bazlı süre ve ayrıca 5 dakika bildirimi
- [ ] Harici Supabase SQL, işlev ve gizli anahtar kurulumu — kullanıcı panelinde uygulanması gerekiyor

## Sade arayüz (3 sekme)
- [x] Yolcu ekranı: harita üstünde alt kart (durağınız, kalan süre, yoklama, açılınca dikey durak listesi) ve 3 sekme
- [x] Yolcu: küçük alt kart, son 2 dakikada nazik nabız + bip, tek ekranlık Radyo/Telsiz ve Bilgi sekmeleri
- [ ] Yeni radyo ekranını ve 2 dakika nabzını gerçek yayında dene
- [ ] Sabah verilen yoklama cevabı aynı günü mü saysın — kullanıcı cevabı bekleniyor (harici bildirim işlevi yalnızca ertesi günü kabul ediyor)
- [ ] Yolcu alt kartını canlı yayın sırasında (süre, geçilen duraklar) gerçek cihazda dene
- [x] Şoför ekranı: Servis · Telsiz & Radyo · Durak & Bilgi; uyarılar ve sürüş özeti bilgi sekmesinde

## Küçük ekranlar ve ortak şoför düzeni
- [x] Yolcu ekranını dinamik yükseklikte kaymasız yap ve kısa ekranlara uyarla
- [x] Şoför ekranını Servis · Telsiz & Radyo · Durak & Bilgi düzenine geçir
- [x] Şoför haritasına ortak ölçülü alt kart, radyoya ortak görünüm ekle
- [x] Ahize ve Play/Pause telsiz sinyallerini beraber destekle, emniyet kurallarını test et
- [x] Küçük ekranlarda yolcu/şoför sekmelerini tarayıcıda kontrol et
- [ ] Araçta gerçek Bluetooth tuşlarını dene — kullanıcının telefonu ve teybi gerekiyor
