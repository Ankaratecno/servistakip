import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { vehicleBadge } from "@/components/map-vehicle";
import { VEHICLES, type VehicleId } from "@/lib/vehicles";

interface GarageProps {
  /** Garaj açıldığında sahnede duran araç. */
  initial: VehicleId;
  onSelect: (id: VehicleId) => void;
}

/** Şoförün günlük aracını seçtiği garaj: araç dönen platformda sergilenir. */
export default function Garage({ initial, onSelect }: GarageProps) {
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      VEHICLES.findIndex((vehicle) => vehicle.id === initial),
    ),
  );
  const [spinning, setSpinning] = useState(true);
  const slotRef = useRef<HTMLDivElement>(null);
  const vehicle = VEHICLES[index] ?? VEHICLES[0];
  const vehicleId = vehicle?.id ?? initial;

  useEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    slot.replaceChildren(vehicleBadge(vehicleId));
  }, [vehicleId]);

  const move = (delta: number) =>
    setIndex((current) => (current + delta + VEHICLES.length) % VEHICLES.length);

  if (!vehicle) return null;

  return (
    <div
      className="garage fixed inset-0 z-[2000] flex flex-col overflow-y-auto bg-background text-foreground"
      role="dialog"
      aria-modal="true"
      aria-label="Garaj"
    >
      <header className="px-5 pt-8 text-center">
        <div className="hud-label">Garaj</div>
        <h1 className="mt-1 text-2xl font-black">Bugünkü aracını seç</h1>
      </header>

      <div className="garage-stage">
        <div className="garage-tilt">
          <div className={`garage-spin${spinning ? "" : " is-paused"}`}>
            <span className="garage-disc" aria-hidden="true" />
            <div ref={slotRef} className="garage-slot" />
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => move(-1)}
          aria-label="Önceki araç"
          className="absolute left-2 top-1/2 h-12 w-12 -translate-y-1/2 rounded-full border border-border bg-card/80"
        >
          <ChevronLeft className="h-6 w-6" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => move(1)}
          aria-label="Sonraki araç"
          className="absolute right-2 top-1/2 h-12 w-12 -translate-y-1/2 rounded-full border border-border bg-card/80"
        >
          <ChevronRight className="h-6 w-6" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setSpinning((value) => !value)}
          aria-label={spinning ? "Dönmeyi durdur" : "Aracı döndür"}
          className="absolute bottom-2 right-2 h-10 w-10 rounded-full border border-border bg-card/80"
        >
          {spinning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>
      </div>

      <div className="mx-auto w-full max-w-md flex-1 px-5 pb-8">
        <div className="flex justify-center gap-2" aria-hidden="true">
          {VEHICLES.map((item, i) => (
            <span
              key={item.id}
              className={`h-1.5 rounded-full transition-all ${i === index ? "w-8 bg-primary" : "w-3 bg-muted"}`}
            />
          ))}
        </div>
        <div className="mt-4 text-center" aria-live="polite">
          <div className="hud-label">
            {index + 1} / {VEHICLES.length}
          </div>
          <h2 className="mt-1 text-xl font-black text-primary">{vehicle.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{vehicle.tagline}</p>
        </div>
        <ul className="mt-4 flex flex-wrap justify-center gap-2">
          {vehicle.features.map((feature) => (
            <li
              key={feature}
              className="rounded-full border border-border bg-secondary/70 px-3 py-1 text-xs font-semibold"
            >
              {feature}
            </li>
          ))}
        </ul>
        <Button
          type="button"
          onClick={() => onSelect(vehicle.id)}
          className="mt-6 h-14 w-full gap-2 rounded-md text-base font-black"
        >
          <Check className="h-5 w-5" />
          BU ARAÇLA BAŞLA
        </Button>
      </div>
    </div>
  );
}
