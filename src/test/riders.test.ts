import { describe, expect, it } from "vitest";
import { attendanceChanges, toRoster, upsertRider, type PresencePayload } from "@/lib/riders";

const presence = (over: Partial<PresencePayload> = {}): PresencePayload => ({
  type: "presence",
  stopId: "pazar",
  stopName: "Pazar Sokak",
  ts: 1,
  ...over,
});

describe("yolcu kadrosu", () => {
  it("yolcunun adı ve istediği kod şoför listesine girer", () => {
    const riders = upsertRider([], "a", presence({ name: " Yaren Azra ", code: "0648" }), 5);
    expect(riders).toEqual([
      {
        peerId: "a",
        stopId: "pazar",
        stopName: "Pazar Sokak",
        name: "Yaren Azra",
        code: "0648",
        attendance: null,
        ts: 5,
      },
    ]);
  });

  it("izin verilen aralık dışındaki koda boş bir yolcu kodu verir", () => {
    const riders = upsertRider([], "a", presence({ code: "0658" }), 1);
    expect(riders[0]?.code).toBe("0601");
  });

  it("kod seçmeyene boş numara verilir ve sonraki bildirimde değişmez", () => {
    let riders = upsertRider([], "a", presence({ code: "0601" }), 1);
    riders = upsertRider(riders, "b", presence(), 2);
    expect(riders.find((r) => r.peerId === "b")?.code).toBe("0602");
    riders = upsertRider(riders, "b", presence({ name: "Ali" }), 3);
    expect(riders.find((r) => r.peerId === "b")?.code).toBe("0602");
  });

  it("başkasının kodunu isteyen yolcuya boş kod verilir", () => {
    let riders = upsertRider([], "a", presence({ code: "0619" }), 1);
    riders = upsertRider(riders, "b", presence({ code: "0619" }), 2);
    expect(riders.find((r) => r.peerId === "a")?.code).toBe("0619");
    expect(riders.find((r) => r.peerId === "b")?.code).toBe("0601");
  });

  it("gelmeyeceğim cevabı yalnızca değiştiği anda haber olur", () => {
    const first = upsertRider([], "a", presence({ code: "0648" }), 1);
    const second = upsertRider(first, "a", presence({ code: "0648", attendance: "skip" }), 2);
    expect(attendanceChanges(first, second).map((r) => r.attendance)).toEqual(["skip"]);
    const third = upsertRider(second, "a", presence({ code: "0648", attendance: "skip" }), 3);
    expect(attendanceChanges(second, third)).toEqual([]);
  });

  it("kadro kod sırasıyla yayınlanır", () => {
    let riders = upsertRider([], "a", presence({ code: "0648" }), 1);
    riders = upsertRider(riders, "b", presence({ code: "0619" }), 2);
    expect(toRoster(riders).map((e) => e.code)).toEqual(["0619", "0648"]);
  });
});
