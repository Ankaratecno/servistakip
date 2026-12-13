// Şoförün telsiz kanalı: 0600 herkese açık genel kanal, 0601–0650 tek bir yolcuyla özel konuşma.
import { toRoster, type Rider } from "@/lib/riders";
import { callLabel, DRIVER_CODE } from "@/lib/telsiz-codes";

export interface TelsizChannel {
  /** null: genel kanal (bütün servis). */
  peerId: string | null;
  code: string;
  label: string;
}

export const GENERAL_CHANNEL: TelsizChannel = {
  peerId: null,
  code: DRIVER_CODE,
  label: "GENEL SERVİS",
};

/** Genel kanal her zaman ilk sıradadır; ardından bağlı yolcular kod sırasıyla gelir. */
export function channelList(riders: Rider[]): TelsizChannel[] {
  return [
    GENERAL_CHANNEL,
    ...toRoster(riders).map((entry) => ({
      peerId: entry.peerId,
      code: entry.code,
      label: callLabel(entry).replace(`${entry.code} · `, "") || "Yolcu",
    })),
  ];
}

/** Seçili kanal; yolcu ayrıldıysa genel kanala düşer. */
export function currentChannel(channels: TelsizChannel[], peerId: string | null): TelsizChannel {
  return channels.find((channel) => channel.peerId === peerId) ?? GENERAL_CHANNEL;
}

/** İleri tuşu: sıradaki kanala geçer, son yolcudan sonra genele döner. */
export function stepChannel(
  channels: TelsizChannel[],
  peerId: string | null,
  step: 1 | -1 = 1,
): TelsizChannel {
  if (!channels.length) return GENERAL_CHANNEL;
  const at = Math.max(
    0,
    channels.findIndex((channel) => channel.peerId === peerId),
  );
  return channels[(at + step + channels.length) % channels.length] ?? GENERAL_CHANNEL;
}

/** Yolcu sesi herkese mi gider? Şoför o yolcuyu özel kanala aldıysa yalnız şoför duyar. */
export function riderSpeechIsPublic(selectedPeerId: string | null, speakerPeerId: string): boolean {
  return selectedPeerId !== speakerPeerId;
}
