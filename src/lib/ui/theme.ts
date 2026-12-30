export const themeStorageKey = "reprorelay-theme";
export const themeChangeEvent = "reprorelay-theme-change";
export type Theme = "light" | "dark";

// Constant-only bootstrap, no user/session data. Runs before paint in the root layout.
export const themeBootstrap = `(function(){var t;try{t=localStorage.getItem("${themeStorageKey}")}catch(e){}document.documentElement.dataset.theme=t==="light"||t==="dark"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"})()`;

export function readTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function subscribeTheme(onChange: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const update = () => {
    let preference: string | null = null;
    try { preference = window.localStorage.getItem(themeStorageKey); } catch { /* Storage can be unavailable. */ }
    document.documentElement.dataset.theme = preference === "light" || preference === "dark" ? preference : media.matches ? "dark" : "light";
    onChange();
  };
  const storage = (event: StorageEvent) => { if (event.key === themeStorageKey || event.key === null) update(); };
  window.addEventListener(themeChangeEvent, onChange);
  window.addEventListener("storage", storage);
  media.addEventListener("change", update);
  return () => {
    window.removeEventListener(themeChangeEvent, onChange);
    window.removeEventListener("storage", storage);
    media.removeEventListener("change", update);
  };
}

export function toggleTheme(): void {
  const next = readTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { window.localStorage.setItem(themeStorageKey, next); } catch { /* The current page still changes without storage. */ }
  window.dispatchEvent(new Event(themeChangeEvent));
}
