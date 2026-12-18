import { describe, expect, it } from "vitest";
import type { Rider } from "@/lib/riders";
import {
  channelLine,
  channelList,
  GENERAL_CHANNEL,
  telsizScreen,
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
const riders = [rider("b", "0603", null, "Sıhhiye"), rider("a", "0602", "Ali", "Kızılay")];

describe("telsiz kanalları", () => {
  it("ilk kanal 0600 genel servistir, yolcular kod sırasıyla gelir", () => {
    expect(channelList(riders).map((c) => `${c.code} ${c.label}`)).toEqual([
      "0600 GENEL SERVİS",
      "0602 Ali",
      "0603 Sıhhiye",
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

  it("yolcu kaptanla özel hattı (0601) seçtiyse sesi yayına hiç karışmaz", () => {
    expect(riderSpeechIsPublic(null, "a", true)).toBe(false);
    expect(riderSpeechIsPublic("b", "a", true)).toBe(false);
  });
});

describe("mandal açıkken teyp ekranı", () => {
  const ahmet = { peerId: "a", code: "0601", label: "Ahmet" };
  it("genel kanal satırı CH 0600 · Genel Servis'tir", () => {
    expect(channelLine(GENERAL_CHANNEL)).toBe("CH 0600 · Genel Servis");
    expect(channelLine(ahmet)).toBe("CH 0601 · Ahmet");
  });
  it("şoför konuşurken MANDAL AÇIK · Kaptan yazar", () => {
    expect(telsizScreen({ talking: true, receiving: null, channel: GENERAL_CHANNEL })).toEqual({
      title: "MANDAL AÇIK · Kaptan",
      artist: "CH 0600 · Genel Servis",
    });
  });
  it("yolcu konuşurken kodu ve adıyla Konuşuyor... yazar", () => {
    expect(telsizScreen({ talking: false, receiving: "0601 · Ahmet", channel: ahmet })?.title).toBe(
      "0601 · Ahmet Konuşuyor...",
    );
  });
  it("hat boşken şarkı adına dönülür", () => {
    expect(telsizScreen({ talking: false, receiving: null, channel: GENERAL_CHANNEL })).toBeNull();
  });
});
