// Şoför çalma listesi kalıcılığı.
// Yolcu istek şarkılarında (song-store.ts) kullanılan mantığın aynısı, ama
// şoförün kendi eklediği dosyalar için: dosyaların kendisi (blob), liste
// sırası, o an çalan parça ve kaldığı saniye cihazın IndexedDB deposunda
// saklanır. Sayfa yenilense, bağlantı kopsa da liste sıfırlanmaz.
//
// Her istasyonun (Elektro Radyo, Enterasan Radyo — stations.ts) kendi listesi
// vardır: parçalar `station` alanıyla ayrılır, devam notu istasyon başına
// tutulur. Eski kayıtlarda `station` yoksa Elektro sayılır.

import type { StationId } from "@/lib/stations";

const DB_NAME = "acrob-driver-library";
const TRACKS = "tracks";
const STATE = "state";
const VERSION = 2;

/** Kaldığı yerden devam ederken bu kadar geri sarılır. */
export const LIBRARY_REWIND_SEC = 2;

/** `station` alanı olmayan eski kayıtların ait olduğu istasyon. */
const DEFAULT_STATION: StationId = "elektro";

export interface StoredTrack {
  id: string;
  name: string;
  /** Liste içindeki sıra (0 tabanlı) */
  order: number;
  mime: string;
  ts: number;
  blob: Blob;
  /** Bu parçanın ait olduğu istasyon. */
  station?: StationId;
}

export interface LibraryState {
  /** O an çalan parçanın kimliği */
  trackId: string | null;
  /** Liste içindeki sırası */
  index: number;
  /** Saniye cinsinden son not edilen an */
  position: number;
  ts: number;
}

function stateKey(station: StationId): string {
  return `last:${station}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TRACKS)) db.createObjectStore(TRACKS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STATE)) db.createObjectStore(STATE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveTracks(tracks: StoredTrack[]): Promise<void> {
  if (tracks.length === 0) return;
  try {
    const db = await openDb();
    const store = db.transaction(TRACKS, "readwrite").objectStore(TRACKS);
    tracks.forEach((t) => store.put(t));
  } catch {
    /* kota dolu olabilir */
  }
}

/** Yalnızca verilen istasyonun parçaları, sırayla. */
export async function listTracks(station: StationId): Promise<StoredTrack[]> {
  try {
    const db = await openDb();
    const all = await new Promise<StoredTrack[]>((resolve) => {
      const req = db.transaction(TRACKS, "readonly").objectStore(TRACKS).getAll();
      req.onsuccess = () => resolve((req.result as StoredTrack[]) ?? []);
      req.onerror = () => resolve([]);
    });
    return all
      .filter((t) => (t.station ?? DEFAULT_STATION) === station)
      .sort((a, b) => a.order - b.order || a.ts - b.ts);
  } catch {
    return [];
  }
}

export async function deleteTrack(id: string): Promise<void> {
  try {
    const db = await openDb();
    db.transaction(TRACKS, "readwrite").objectStore(TRACKS).delete(id);
  } catch {
    /* ignore */
  }
}

/** Yalnızca verilen istasyonun listesini ve devam notunu siler. */
export async function clearTracks(station: StationId): Promise<void> {
  try {
    const db = await openDb();
    const store = db.transaction(TRACKS, "readwrite").objectStore(TRACKS);
    const all = await new Promise<StoredTrack[]>((resolve) => {
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredTrack[]) ?? []);
      req.onerror = () => resolve([]);
    });
    all
      .filter((t) => (t.station ?? DEFAULT_STATION) === station)
      .forEach((t) => store.delete(t.id));
    db.transaction(STATE, "readwrite").objectStore(STATE).delete(stateKey(station));
  } catch {
    /* ignore */
  }
}

/** Liste sırasını yeniden numaralar (silme/ekleme sonrası). */
export async function reorderTracks(ids: string[]): Promise<void> {
  try {
    const db = await openDb();
    const store = db.transaction(TRACKS, "readwrite").objectStore(TRACKS);
    ids.forEach((id, i) => {
      const req = store.get(id);
      req.onsuccess = () => {
        const t = req.result as StoredTrack | undefined;
        if (t) store.put({ ...t, order: i });
      };
    });
  } catch {
    /* ignore */
  }
}

export async function saveLibraryState(station: StationId, state: LibraryState): Promise<void> {
  try {
    const db = await openDb();
    db.transaction(STATE, "readwrite").objectStore(STATE).put(state, stateKey(station));
  } catch {
    /* ignore */
  }
}

export async function loadLibraryState(station: StationId): Promise<LibraryState | null> {
  try {
    const db = await openDb();
    return await new Promise<LibraryState | null>((resolve) => {
      const req = db.transaction(STATE, "readonly").objectStore(STATE).get(stateKey(station));
      req.onsuccess = () => resolve((req.result as LibraryState) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
