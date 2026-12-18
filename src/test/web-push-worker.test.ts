import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
interface WorkerEvent {
  data?: { json: () => unknown };
  notification?: { close: () => void; data: { url: string } };
  waitUntil: (promise: Promise<unknown>) => void;
}
interface FakeClient {
  url: string;
  focus: () => Promise<void>;
  postMessage: (data: unknown) => void;
}
function worker(extra: { clients?: FakeClient[]; globals?: Record<string, unknown> } = {}) {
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
      matchAll: async () => extra.clients ?? [],
      openWindow: async (url: string) => {
        opened.push(url);
      },
    },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self,
    URL,
    caches: {},
    ...extra.globals,
  });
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
  it("bildirime tıklanınca sayfaya 'bildirimle açıldı' işareti bırakır ve açık sayfaya haber verir", async () => {
    const stored: Record<string, string> = {};
    const messages: unknown[] = [];
    let focused = 0;
    const scope = "https://ankaratecno.github.io/servistakip/";
    const w = worker({
      clients: [
        {
          url: scope,
          focus: async () => {
            focused += 1;
          },
          postMessage: (data) => messages.push(data),
        },
      ],
      globals: {
        Response: class {
          constructor(public body: string) {}
        },
        caches: {
          open: async () => ({
            put: async (key: string, res: { body: string }) => {
              stored[key] = res.body;
            },
          }),
        },
      },
    });
    let done: Promise<unknown> | undefined;
    w.handlers["notificationclick"]!({
      notification: { close: () => {}, data: { url: scope } },
      waitUntil: (p: Promise<unknown>) => {
        done = p;
      },
    });
    await done;
    const mark = JSON.parse(stored["/servistakip/__push-open"] ?? "{}") as { ts?: number };
    expect(typeof mark.ts).toBe("number");
    expect(focused).toBe(1);
    expect(messages).toEqual([{ type: "push-open" }]);
    expect(w.opened).toEqual([]);
  });
});
