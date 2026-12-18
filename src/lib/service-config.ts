// Servis aracı bilgileri - koda gömülü (yalnızca bu plakalı şoför "başlat" diyebilir)
export const SERVICE_INFO = {
  plate: "06 FNJ 165",
  driverName: "TANER BAYSAL",
  driverAge: 32,
  licenseClasses: "B C D F",
  bloodType: "AB RH +",
  srcClasses: "1, 3, 5 + SINIF 1",
  vehicle: "Volkswagen Crafter",
  year: 2016,
  operator: "Elektroland Defence",
  route: "İnsafsız Kara Aracı Servis Güzergâhı",
} as const;

// PeerJS'te sabit peer ID - yolcular buraya bağlanır
// Plakadan türetiyoruz ki başka servisle çakışmasın
export const DRIVER_PEER_ID = "acrob-elektroland-06fnj165-driver";

// OSRM public demo (ücretsiz, anahtar yok - yoğun trafik için sonra self-host)
export const OSRM_BASE = "https://router.project-osrm.org";
