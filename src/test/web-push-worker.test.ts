import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
interface WorkerEvent {
  data?: { json: () => unknown };
  notification?: { close: () => void; data: { url: string } };
  waitUntil: (promise: Promise<unknown>) => void;
}
function worker() {
  const handlers: Record<string, (event: WorkerEvent) => void> = {};
  const notifications: { title: string; options: { data: { url: string } } }[] = [];
  const opened: string[] = [];
  const self = {
    registration: {
      scope: "https://ankaratecno.github.io/servistakip/",
      showNotification: async (title: string, options: { data: { url: string } }) => {
        notifications.push({ title, options });
      },
    },
    addEventListener: (type: string, cb: (event: WorkerEvent) => void) => {
      handlers[type] = cb;
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (url: string) => {
        opened.push(url);
      },
    },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self, URL, caches: {} });
  return { handlers, notifications, opened };
}
describe("gerçek push servis çalışanı", () => {
  it("yoklama bildirimine Servisteyim / Gelmeyeceğim butonlarını ve logoyu koyar", async () => {
    const w = worker();
    let done: Promise<unknown> | undefined;
    w.handlers["push"]!({
      data: { json: () => ({ title: "Akşam serviste misiniz?", attendance: true }) },
      waitUntil: (p: Promise<unknown>) => {
        done = p;
      },
    });
    await done;
    const opts = w.notifications[0]!.options as unknown as {
      actions: { action: string; title: string }[];
      icon: string;
    };
    expect(opts.actions.map((a) => a.title)).toEqual(["Servisteyim", "Gelmeyeceğim"]);
    expect(opts.icon).toBe("/servistakip/icon-192.png");
  });
  it("push mesajını bildirim olarak gösterir ve dış bağlantıyı engeller", async () => {
    const w = worker();
    let done: Promise<unknown> | undefined;
    w.handlers["push"]!({
      data: {
        json: () => ({ title: "Servis hareket etti", body: "Yolda", url: "https://example.com/" }),
      },
      waitUntil: (p: Promise<unknown>) => {
        done = p;
      },
    });
    await done;
    expect(w.notifications[0]?.title).toBe("Servis hareket etti");
    expect(w.notifications[0]?.options.data.url).toBe("https://ankaratecno.github.io/servistakip/");
  });
  it("bildirime tıklanınca GitHub alt klasöründeki uygulamayı açar", async () => {
    const w = worker();
    let done: Promise<unknown> | undefined;
    w.handlers["notificationclick"]!({
      notification: {
        close: () => {},
        data: { url: "https://ankaratecno.github.io/servistakip/" },
      },
      waitUntil: (p: Promise<unknown>) => {
        done = p;
      },
    });
    await done;
    expect(w.opened).toEqual(["https://ankaratecno.github.io/servistakip/"]);
  });
});
