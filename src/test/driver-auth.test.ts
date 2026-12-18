import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  driverAccessToken,
  driverSignIn,
  hasDriverSession,
  onDriverSessionLost,
} from "@/lib/driver-auth";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/lib/web-push", () => ({
  PROJECT_URL: "https://x",
  PUBLIC_KEY: "k",
  pushRequest: mocks.request,
}));
const ok = (body: object) => ({ ok: true, json: async () => body }) as Response;
describe("şoför girişi", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.request.mockReset();
  });
  it("bildirim yetkisi olmayan hesap şoför ekranını açamaz", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(ok({ access_token: "a", refresh_token: "r", expires_in: 3600 })),
    );
    mocks.request.mockRejectedValue(new Error("Yetki yok"));
    await expect(driverSignIn("s@x.com", "p")).rejects.toThrow("Yetki yok");
    expect(hasDriverSession()).toBe(false);
  });
  it("yetkili giriş hatırlanır, süresi dolan anahtar yenilenir", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ access_token: "a", refresh_token: "r", expires_at: 1 }))
      .mockResolvedValueOnce(ok({ access_token: "b", refresh_token: "r2", expires_in: 3600 }));
    vi.stubGlobal("fetch", fetchMock);
    mocks.request.mockResolvedValue({});
    await driverSignIn("s@x.com", "p");
    expect(hasDriverSession()).toBe(true);
    expect(await driverAccessToken()).toBe("b");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("grant_type=refresh_token");
  });
  it("internet kesikken anahtar yenilenemezse oturum silinmez", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ access_token: "a", refresh_token: "r", expires_at: 1 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    mocks.request.mockResolvedValue({});
    await driverSignIn("s@x.com", "p");
    const lost = vi.fn();
    const off = onDriverSessionLost(lost);
    await expect(driverAccessToken()).rejects.toThrow();
    off();
    expect(hasDriverSession()).toBe(true);
    expect(lost).not.toHaveBeenCalled();
  });
  it("giriş sunucusu oturumu reddederse şoföre haber verilir", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ access_token: "a", refresh_token: "r", expires_at: 1 }))
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({}) } as Response);
    vi.stubGlobal("fetch", fetchMock);
    mocks.request.mockResolvedValue({});
    await driverSignIn("s@x.com", "p");
    const lost = vi.fn();
    const off = onDriverSessionLost(lost);
    await expect(driverAccessToken()).rejects.toThrow("Şoför oturumu sona erdi.");
    off();
    expect(lost).toHaveBeenCalledTimes(1);
    expect(hasDriverSession()).toBe(false);
  });
});
