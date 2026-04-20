import { create } from "zustand";

const STORAGE_KEY = "drishti-theme";

function getSystemPref() {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveActive(mode) {
  return mode === "system" ? getSystemPref() : mode;
}

function applyToDom(active) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", active === "dark");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", active === "dark" ? "#0f172a" : "#ffffff");
  }
}

const storedMode = (() => {
  if (typeof localStorage === "undefined") return "system";
  const v = localStorage.getItem(STORAGE_KEY);
  return v === "dark" || v === "light" ? v : "system";
})();

const initialActive = resolveActive(storedMode);
applyToDom(initialActive);

export const useThemeStore = create((set, get) => ({
  mode: storedMode,
  active: initialActive,

  setMode: (mode) => {
    const active = resolveActive(mode);
    applyToDom(active);
    try {
      if (mode === "system") localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, mode);
    } catch {}
    set({ mode, active });
  },

  toggle: () => {
    const next = get().active === "dark" ? "light" : "dark";
    get().setMode(next);
  },
}));

if (typeof window !== "undefined") {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener?.("change", () => {
    const { mode, setMode } = useThemeStore.getState();
    if (mode === "system") setMode("system");
  });
}
