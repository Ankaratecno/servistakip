export interface RadioStatePayload {
  type: "radio";
  playing: boolean;
  title: string | null;
  /** İstek şarkısındaki istekçi etiketi (örn. "AZRA İSTEĞİ"). */
  rider: string | null;
  index: number;
  total: number;
  /** Yayının kimliği: hangi istasyon çalıyor (stations.ts). */
  station?: string;
  ts: number;
}

/** YAPILACAKLAR3 #24: yolcu ses akışı gelmediyse şoförden yeniden çağrı ister. */
export interface RadioRequestPayload {
  type: "radio-req";
  ts: number;
}

/** YAPILACAKLAR3 #27: yolcu "sesi alıyorum / dinliyorum" bildirimi. */
export interface RadioAckPayload {
  type: "audio-ok";
  /** Ses akışı geldi (muted olabilir) */
  stream: boolean;
  /** Yolcu radyoyu açtı, gerçekten duyuyor */
  listening: boolean;
  ts: number;
}
