import { useEffect, useState } from "react";
export function RequestDisplay({ title, rider }: { title: string | null; rider: string | null }) {
  const [showRider, setShowRider] = useState(false);
  useEffect(() => {
    if (!rider) {
      setShowRider(false);
      return;
    }
    setShowRider(false);
    const id = window.setInterval(() => setShowRider((s) => !s), 4000);
    return () => window.clearInterval(id);
  }, [rider]);

  return (
    <div className="font-bold text-lg tracking-wide truncate text-foreground">
      {showRider && rider ? `· ${rider}` : (title ?? "—")}
    </div>
  );
}
