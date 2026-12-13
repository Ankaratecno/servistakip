import { BusFront, ChevronRight, Mic } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SERVICE_INFO } from "@/lib/service-config";
import { speakerBadge, type TelsizSpeakerPayload } from "@/lib/telsiz";

export default function DriverInfoBadge({
  speaker = null,
}: {
  /** Telsizde konuşan kişi; varken plaka yerine adı ve durağı görünür. */
  speaker?: Pick<TelsizSpeakerPayload, "who" | "name" | "stop"> | null;
}) {
  const [open, setOpen] = useState(false);
  const talk = speakerBadge(speaker);

  if (talk) {
    return (
      <div
        role="status"
        className="absolute left-1/2 top-5 z-[520] flex h-12 max-w-[calc(100vw_-_8.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-live/60 bg-live px-3 text-live-foreground shadow-lg"
      >
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center">
          <span className="ptt-ring absolute inset-0 rounded-full border-2 border-live-foreground/70" />
          <Mic className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 pr-1 leading-tight">
          <span className="block truncate text-sm font-black">{talk.title}</span>
          {talk.detail && (
            <span className="block truncate text-[11px] font-semibold opacity-90">
              {talk.detail}
            </span>
          )}
        </span>
      </div>
    );
  }

  return (
    <div className="absolute left-1/2 top-5 z-[520] -translate-x-1/2">
      <Button
        type="button"
        variant="secondary"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Şoför bilgilerini göster"
        className="h-12 gap-2 rounded-full border border-border bg-card/95 px-4 text-foreground shadow-lg backdrop-blur"
      >
        <BusFront className="h-5 w-5 text-primary" aria-hidden="true" />
        <span className="whitespace-nowrap text-base font-bold">{SERVICE_INFO.plate}</span>
        <ChevronRight
          className={`h-4 w-4 text-primary transition-transform duration-200 ${open ? "rotate-90" : ""}`}
          aria-hidden="true"
        />
      </Button>

      {open && (
        <div className="absolute left-1/2 top-14 w-[min(15rem,calc(100vw_-_1.5rem))] -translate-x-1/2 rounded-md border border-primary/50 bg-card/95 p-4 text-primary shadow-xl backdrop-blur">
          <div className="mb-3 border-b border-primary/30 pb-2 text-xs font-black uppercase">
            Şoför Bilgileri
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs font-bold">
            <dt>ŞOFÖR ADI</dt>
            <dd>{SERVICE_INFO.driverName}</dd>
            <dt>YAŞ</dt>
            <dd>{SERVICE_INFO.driverAge}</dd>
            <dt>EHLİYET</dt>
            <dd>{SERVICE_INFO.licenseClasses}</dd>
            <dt>KAN GRUBU</dt>
            <dd>{SERVICE_INFO.bloodType}</dd>
            <dt>SRC</dt>
            <dd>{SERVICE_INFO.srcClasses}</dd>
          </dl>
        </div>
      )}
    </div>
  );
}
