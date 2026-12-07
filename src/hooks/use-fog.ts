import { useEffect, useState } from "react";
import { fetchWeather, isFoggy } from "@/lib/weather";

const REFRESH_MS = 10 * 60 * 1000;

/** Verilen konumda hava sisli mi? Konum ~1 km değişince ve 10 dakikada bir yenilenir. */
export function useFog(position: { lat: number; lng: number } | null): boolean {
  const [foggy, setFoggy] = useState(false);
  const lat = position ? Number(position.lat.toFixed(2)) : null;
  const lng = position ? Number(position.lng.toFixed(2)) : null;

  useEffect(() => {
    if (lat === null || lng === null) return;
    let cancelled = false;
    const load = () =>
      void fetchWeather(lat, lng).then((w) => {
        if (!cancelled && w) setFoggy(isFoggy(w));
      });
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [lat, lng]);

  return foggy;
}
