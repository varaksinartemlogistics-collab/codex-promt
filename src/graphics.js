// Graphics profiles. The choice is a display setting of this browser: it lives
// in localStorage and never enters a save. `?low` in the address only picks the
// first profile when nothing has been chosen yet.
export const storageKey = "te-graphics";
export const qualities = ["low", "medium", "high"];
export const qualityNames = {
  low: "Низкая",
  medium: "Средняя",
  high: "Высокая",
};
// Console hints: what each profile costs.
export const qualityNotes = {
  low: "Разрешение 0,7 и без теней: быстрее всего.",
  medium: "Полное разрешение с тенями.",
  high: "До 1,5× на экранах высокой плотности, с тенями.",
};

// Pixel ratio and shadows of a profile on a screen with `dpr`.
export function graphicsSettings(quality, dpr = 1) {
  if (quality === "low") return { pixelRatio: 0.7, shadows: false };
  if (quality === "medium") return { pixelRatio: 1, shadows: true };
  return {
    pixelRatio: Math.min(1.5, Math.max(1, Number.isFinite(dpr) ? dpr : 1)),
    shadows: true,
  };
}

// What the page starts with: a saved choice, else ?low, else high.
export function initialQuality(search = "", stored = null) {
  if (qualities.includes(stored)) return stored;
  if (new URLSearchParams(search).has("low")) return "low";
  return "high";
}

// Storage may be blocked: the choice then lasts until reload.
function browserStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadQuality(storage = browserStorage()) {
  try {
    return storage?.getItem(storageKey) ?? null;
  } catch {
    return null;
  }
}

export function saveQuality(quality, storage = browserStorage()) {
  try {
    if (qualities.includes(quality)) storage?.setItem(storageKey, quality);
  } catch {
    // Nothing to remember.
  }
}
