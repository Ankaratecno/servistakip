// Şoförün telsiz kanalı: 0600 herkese açık genel kanal, 0602–0650 tek bir yolcuyla özel konuşma.
import { toRoster, type Rider } from "@/lib/riders";
import { callLabel, DRIVER_CALL_NAME, DRIVER_CODE } from "@/lib/telsiz-codes";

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

/**
 * Yolcu sesi herkese mi gider? Yolcu kaptanla özel hattı (0601) seçtiyse ya da
 * şoför o yolcuyu özel kanala aldıysa yalnız şoför duyar.
 */
export function riderSpeechIsPublic(
  selectedPeerId: string | null,
  speakerPeerId: string,
  askedPrivate = false,
): boolean {
  return !askedPrivate && selectedPeerId !== speakerPeerId;
}

/** Teyp ekranındaki kanal satırı: "CH 0600 · Genel Servis" ya da "CH 0602 · Ahmet". */
export function channelLine(channel: TelsizChannel): string {
  return `CH ${channel.code} · ${channel.peerId === null ? "Genel Servis" : channel.label}`;
}

/**
 * Mandal açıkken araç teybi ve bildirim kartında şarkı adı yerine görünen iki satır;
 * hat boşsa null (şarkı adı geri gelir). receiving: konuşan yolcunun "0602 · Ahmet" etiketi.
 */
export function telsizScreen(state: {
  talking: boolean;
  receiving: string | null;
  channel: TelsizChannel;
}): { title: string; artist: string } | null {
  const artist = channelLine(state.channel);
  if (state.talking) return { title: `MANDAL AÇIK · ${DRIVER_CALL_NAME}`, artist };
  if (state.receiving) return { title: `${state.receiving} Konuşuyor...`, artist };
  return null;
}
