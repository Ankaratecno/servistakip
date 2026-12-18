import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DriverPush from "@/components/DriverPush";
const mocks = vi.hoisted(() => ({ request: vi.fn(), login: vi.fn() }));
vi.mock("@/lib/web-push", async () => {
  const rules = await import("../../deployment/servistakip-push/rules");
  return {
    approachEligible: rules.approachEligible,
    driverPushLogin: mocks.login,
    pushRequest: mocks.request,
  };
});
describe("yetkili şoför bildirimleri", () => {
  beforeEach(() => {
    mocks.request.mockReset().mockResolvedValue({ sent: 1 });
    mocks.login.mockReset().mockResolvedValue("test-session");
  });
  it("yetkili hesap girişi yapılmadan yayın bildirim göndermez", () => {
    render(<DriverPush running={true} etas={{ a: { durationS: 100 } }} />);
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("yayın başlayınca durak başına süreli hareket ve eşik içindeki durak bildirimi yollar, tekrar yollamaz", async () => {
    const view = render(
      <DriverPush running={false} etas={{ a: { durationS: 240 }, b: { durationS: 400 } }} />,
    );
    fireEvent.change(screen.getByLabelText("Bildirim hesabı e-posta"), {
      target: { value: "driver@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Bildirim hesabı şifre"), {
      target: { value: "test-only" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Bildirim Hesabına Giriş" }).closest("form")!,
    );
    await screen.findByRole("button", { name: "Sabah Yoklamasını Yenile" });
    view.rerender(<DriverPush running={true} etas={{}} />);
    expect(mocks.request).not.toHaveBeenCalled();
    view.rerender(
      <DriverPush running={true} etas={{ a: { durationS: 240 }, b: { durationS: 400 } }} />,
    );
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(3));
    expect(mocks.request).toHaveBeenCalledWith(
      "send",
      expect.objectContaining({ kind: "departure", stopId: "a", seconds: 240 }),
      "test-session",
    );
    expect(mocks.request).toHaveBeenCalledWith(
      "send",
      expect.objectContaining({ kind: "departure", stopId: "b", seconds: 400 }),
      "test-session",
    );
    expect(mocks.request).toHaveBeenCalledWith(
      "send",
      expect.objectContaining({ kind: "approach", stopId: "a", seconds: 240 }),
      "test-session",
    );
    view.rerender(
      <DriverPush running={true} etas={{ a: { durationS: 230 }, b: { durationS: 350 } }} />,
    );
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(3));
  });
  it("şoför oturumu verilince form göstermeden güncel anahtarla gönderir", async () => {
    const getToken = vi.fn().mockResolvedValue("fresh-session");
    render(<DriverPush running={true} etas={{ a: { durationS: 200 } }} getToken={getToken} />);
    expect(screen.queryByLabelText("Bildirim hesabı e-posta")).toBeNull();
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
    expect(mocks.request).toHaveBeenCalledWith(
      "send",
      expect.objectContaining({ kind: "departure", stopId: "a" }),
      "fresh-session",
    );
  });
  it("bağlantı kopup yeniden kurulunca aynı seferde bildirimler yinelenmez", async () => {
    const getToken = vi.fn().mockResolvedValue("fresh-session");
    const etas = { a: { durationS: 200 } };
    const view = render(
      <DriverPush running={true} etas={etas} getToken={getToken} tripId="trip-1" />,
    );
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
    expect(mocks.request).toHaveBeenCalledWith(
      "send",
      expect.objectContaining({ tripId: "trip-1", kind: "departure" }),
      "fresh-session",
    );
    view.rerender(<DriverPush running={false} etas={{}} getToken={getToken} tripId="trip-1" />);
    view.rerender(
      <DriverPush running={true} etas={{ ...etas }} getToken={getToken} tripId="trip-1" />,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(mocks.request).toHaveBeenCalledTimes(2);
  });
});
