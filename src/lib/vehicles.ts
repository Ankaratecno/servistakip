// Şoförün garajdan seçtiği araç: haritada hem şoföre hem yolculara bu araç görünür.

export type VehicleId = "crafter" | "servis";

export interface VehicleInfo {
  id: VehicleId;
  name: string;
  tagline: string;
  features: string[];
}

export const VEHICLES: VehicleInfo[] = [
  {
    id: "crafter",
    name: "Crafter Beyaz",
    tagline: "Şu an kullandığın araç",
    features: ["Düz beyaz gövde", "Standart tavan", "Koyu cam kuşağı"],
  },
  {
    id: "servis",
    name: "Crafter Personel Servisi",
    tagline: "Uzun şasi, yüksek tavan",
    features: ["Mavi servis şeridi", "Yüksek tavan", "Tavan kliması", "Servis tabelası"],
  },
];

export const DEFAULT_VEHICLE: VehicleId = "crafter";
const VEHICLE_KEY = "acrob-vehicle";

export function isVehicleId(value: unknown): value is VehicleId {
  return VEHICLES.some((vehicle) => vehicle.id === value);
}

export function readVehicle(): VehicleId {
  try {
    const saved = localStorage.getItem(VEHICLE_KEY);
    return isVehicleId(saved) ? saved : DEFAULT_VEHICLE;
  } catch {
    return DEFAULT_VEHICLE;
  }
}

export function saveVehicle(id: VehicleId) {
  try {
    localStorage.setItem(VEHICLE_KEY, id);
  } catch {
    // Depolama kapalıysa seçim yalnızca bu oturumda geçerli olur.
  }
}
