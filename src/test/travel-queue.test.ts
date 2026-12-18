import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/lib/web-push", () => {
  class PushError extends Error {
    readonly status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { PROJECT_URL: "https://x", PUBLIC_KEY: "k", PushError, pushRequest: mocks.request };
});

import { SessionExpiredError } from "@/lib/driver-auth";
import { flushTravelQueue, queuedTravelCount, sendTravelRecord } from "@/lib/travel-learning";
import { PushError } from "@/lib/web-push";

const record = { fromStopId: "a", toStopId: "b", seconds: 120, distanceM: 900, avgKmh: 27 };
const token = async () => "t";

describe("şoför oturumu düşünce kayıt kuyruğu", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.request.mockReset();
  });

  it("oturum yokken kayıt silinmez, kuyrukta bekler ve uyarı durumu döner", async () => {
    const lost = async () => {
      throw new SessionExpiredError("Şoför oturumu yok.");
    };
    expect(await sendTravelRecord("trip", record, lost)).toBe("session");
    expect(queuedTravelCount()).toBe(1);
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("sunucu oturumu reddederse (401) kayıt kuyrukta kalır", async () => {
    mocks.request.mockRejectedValue(new PushError("giriş gerekiyor", 401));
    expect(await sendTravelRecord("trip", record, token)).toBe("session");
    expect(queuedTravelCount()).toBe(1);
  });

  it("internet yokken kayıt bekler, yeniden girişten sonra aynı sefer kimliğiyle gider", async () => {
    mocks.request.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await sendTravelRecord("trip", record, token)).toBe("offline");
    expect(queuedTravelCount()).toBe(1);
    mocks.request.mockResolvedValue({});
    expect(await flushTravelQueue(token)).toBe("sent");
    expect(queuedTravelCount()).toBe(0);
    expect(mocks.request).toHaveBeenLastCalledWith(
      "travel-record",
      expect.objectContaining({ tripId: "trip", fromStopId: "a", toStopId: "b" }),
      "t",
    );
  });

  it("sunucunun geçersiz bulduğu kayıt (400) bir daha gönderilmez", async () => {
    mocks.request.mockRejectedValue(new PushError("uygun değil", 400));
    expect(await sendTravelRecord("trip", record, token)).toBe("sent");
    expect(queuedTravelCount()).toBe(0);
  });
});
