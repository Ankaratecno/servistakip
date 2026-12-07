// Haritadaki ve garajdaki araç: translateZ ile üst üste dizilen dilimlerden oluşur.
import type { VehicleId } from "@/lib/vehicles";

/** Katman yüksekliği (px): araç bu dilimlerin üst üste dizilmesiyle hacim kazanır. */
function vanSlice(className: string, z: number, front = 0) {
  const slice = document.createElement("span");
  slice.className = `map-van-slice ${className}`;
  slice.style.transform = `translateZ(${z}px)`;
  if (front) slice.style.top = `${front}px`;
  return slice;
}

function addParts(parent: HTMLElement | undefined, classes: string[]) {
  if (!parent) return;
  for (const cls of classes) {
    const part = document.createElement("span");
    part.className = cls;
    parent.append(part);
  }
}

/** Crafter gövdesi: gövde, cam kuşağı ve tavan dilimleri; önü yukarı (kuzeye) bakar. */
export function vanElement(vehicle: VehicleId) {
  const servis = vehicle === "servis";
  const van = document.createElement("span");
  van.className = servis ? "map-van is-servis" : "map-van";
  const chassis = vanSlice("map-van-chassis", 2);
  const lower = [4, 6.5, 9, 11.5, 14].map((z, i) => {
    const slice = vanSlice(servis && i < 2 ? "map-van-body is-stripe" : "map-van-body", z);
    slice.style.setProperty("--shade", `${78 + i * 4}%`);
    return slice;
  });
  // Alt gövdeye far ve stop lambaları, üst kenarına dört köşe sinyal lambası.
  addParts(lower[1], [
    "map-van-head is-left",
    "map-van-head is-right",
    "map-van-tail is-left",
    "map-van-tail is-right",
  ]);
  addParts(lower[4], [
    "map-van-blinker is-front is-l",
    "map-van-blinker is-front is-r",
    "map-van-blinker is-rear is-l",
    "map-van-blinker is-rear is-r",
  ]);
  const mirrors = vanSlice("map-van-mirrors", 15);
  // Cam kuşağı öne doğru kısalarak eğimli ön camı oluşturur; servis aracı yüksek tavanlıdır.
  const glassLevels = servis ? [16.5, 19, 21.5, 24, 26.5] : [16.5, 19, 21.5, 24];
  const glassFront = servis ? 13 : 11;
  const glass = glassLevels.map((z, i) => vanSlice("map-van-glass", z, glassFront + i * 2));
  const roofZ = (glassLevels[glassLevels.length - 1] ?? 24) + 2.5;
  const roof = vanSlice("map-van-roof", roofZ, servis ? 22 : 18);
  van.append(chassis, ...lower, mirrors, ...glass, roof);
  if (servis) {
    van.append(
      vanSlice("map-van-sign", roofZ + 1.5),
      vanSlice("map-van-ac", roofZ + 2),
      vanSlice("map-van-ac", roofZ + 4),
    );
  }
  return van;
}

/** Zemine yatan rozet: durum halkası, far hüzmesi, sinyal ışıltıları ve araç. */
export function vehicleBadge(vehicle: VehicleId) {
  const badge = document.createElement("span");
  badge.className = "map-bus-badge is-parked";
  badge.dataset["vehicle"] = vehicle;
  // Durum halkası: hareket halinde yeşil, dururken kırmızı.
  const ring = document.createElement("span");
  ring.className = "map-bus-ring is-stopped";
  // Far hüzmesi: zemine, aracın önüne düşer.
  const beam = document.createElement("span");
  beam.className = "map-bus-beam";
  const glowLeft = document.createElement("span");
  glowLeft.className = "map-bus-sig is-l";
  const glowRight = document.createElement("span");
  glowRight.className = "map-bus-sig is-r";
  const van = vanElement(vehicle);
  for (const el of [ring, beam, glowLeft, glowRight, van]) el.setAttribute("aria-hidden", "true");
  badge.append(ring, beam, glowLeft, glowRight, van);
  return badge;
}

/** Rozetteki aracı başka bir modelle değiştirir (şoför garajdan araç değiştirince). */
export function swapVehicle(badge: HTMLElement, vehicle: VehicleId) {
  if (badge.dataset["vehicle"] === vehicle) return;
  const van = vanElement(vehicle);
  van.setAttribute("aria-hidden", "true");
  badge.querySelector(".map-van")?.replaceWith(van);
  badge.dataset["vehicle"] = vehicle;
}
