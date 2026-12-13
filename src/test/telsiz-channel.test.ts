import { describe, expect, it } from "vitest";
import type { Rider } from "@/lib/riders";
import {
  channelList,
  currentChannel,
  riderSpeechIsPublic,
  stepChannel,
} from "@/lib/telsiz-channel";

const rider = (
  peerId: string,
  code: string,
  name: string | null,
  stopName: string | null,
): Rider => ({
  peerId,
  code,
  name,
  stopName,
  stopId: null,
  attendance: null,
  ts: 0,
});
const riders = [rider("b", "0602", null, "Sıhhiye"), rider("a", "0601", "Ali", "Kızılay")];

describe("telsiz kanalları", () => {
  it("ilk kanal 0600 genel servistir, yolcular kod sırasıyla gelir", () => {
    expect(channelList(riders).map((c) => `${c.code} ${c.label}`)).toEqual([
      "0600 GENEL SERVİS",
      "0601 Ali",
      "0602 Sıhhiye",
    ]);
  });

  it("ileri tuşu sırayla gezer ve sondan sonra genele döner", () => {
    const list = channelList(riders);
    expect(stepChannel(list, null).peerId).toBe("a");
    expect(stepChannel(list, "a").peerId).toBe("b");
    expect(stepChannel(list, "b").peerId).toBeNull();
  });

  it("seçili yolcu ayrılınca genel kanala düşer", () => {
    expect(currentChannel(channelList([]), "a").code).toBe("0600");
    expect(stepChannel(channelList([]), "a").peerId).toBeNull();
  });

  it("yolcu sesi herkese gider; şoför o yolcuyu özel kanala aldıysa gitmez", () => {
    expect(riderSpeechIsPublic(null, "a")).toBe(true);
    expect(riderSpeechIsPublic("b", "a")).toBe(true);
    expect(riderSpeechIsPublic("a", "a")).toBe(false);
  });
});
