// Açılış ekranı (#app-splash) HTML'in içinde gelir, böylece uygulama kodu inmeden görünür.
// Uygulama hazır olunca burada kapatılır; kod hiç çalışmazsa styles.css'teki yedek süre kapatır.

/** Açılış ekranını, en az `minMs` görünmüş olacak şekilde yumuşakça kapatır. */
export function dismissSplash(minMs = 3000) {
  if (typeof document === "undefined") return;
  const el = document.getElementById("app-splash");
  if (!el || el.dataset["state"] === "out") return;
  const wait = Math.max(0, minMs - performance.now());
  window.setTimeout(() => {
    el.dataset["state"] = "out";
  }, wait);
}
