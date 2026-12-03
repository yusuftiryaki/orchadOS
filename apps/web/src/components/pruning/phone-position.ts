// The phone's rough position for the order of the worker's tree list (İP22):
// asked on the worker's tap, never during the camera's start. Null when it is
// denied, missing or slow; the 5 s budget includes the permission prompt,
// which the browser's own timeout does not count.

export const GPS_BUDGET_MS = 5000;

export type PhonePosition = { latitude: number; longitude: number };

export function phonePosition(budgetMs = GPS_BUDGET_MS): Promise<PhonePosition | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    let done = false;
    const finish = (value: PhonePosition | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), budgetMs);
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => finish({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
        () => finish(null),
        { enableHighAccuracy: true, timeout: budgetMs, maximumAge: 30_000 },
      );
    } catch {
      finish(null);
    }
  });
}
