import { describe, expect, it } from "vitest";
import { getStops, resolveRoute } from "@/lib/stops";

const all = getStops();
const ids = (skip: string[]) => resolveRoute(all, "baslangic", new Set(skip)).map((s) => s.id);

describe("otomatik rota atlama", () => {
  it("414. Cadde yoksa 10-13. rotalar düşer", () => {
    const r = ids(["414-cadde"]);
    for (const id of ["r10", "r11", "r12", "r13"]) expect(r).not.toContain(id);
    expect(r).toContain("r16");
  });
  it("Lozan Barışı yoksa hiçbir rota düşmez", () => {
    expect(ids(["lozan"]).filter((i) => i.startsWith("r"))).toEqual(
      ids([]).filter((i) => i.startsWith("r")),
    );
  });
  it("Bozhöyük yoksa 39.9929 rotası düşer", () => {
    expect(ids(["bozhoyuk"])).not.toContain("r16");
  });
  it("18. rota yalnızca TBMM ve Selçuklular birlikte yoksa düşer", () => {
    expect(ids(["tbmm"])).toContain("r18");
    expect(ids(["selcuklular"])).toContain("r18");
    expect(ids(["tbmm", "selcuklular"])).not.toContain("r18");
  });
});
