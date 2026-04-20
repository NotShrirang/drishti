import { Moon, Sun } from "lucide-react";
import { useThemeStore } from "../stores/themeStore";

export default function ThemeToggle({ className = "" }) {
  const active = useThemeStore((s) => s.active);
  const toggle = useThemeStore((s) => s.toggle);
  const isDark = active === "dark";

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Light mode" : "Dark mode"}
      className={`relative inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 bg-white/70 backdrop-blur-md text-slate-700 shadow-sm hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white transition-all duration-300 hover:-translate-y-0.5 overflow-hidden ${className}`}
    >
      <Sun
        className={`absolute w-5 h-5 transition-all duration-500 ${
          isDark
            ? "opacity-0 rotate-90 scale-50"
            : "opacity-100 rotate-0 scale-100"
        }`}
      />
      <Moon
        className={`absolute w-5 h-5 transition-all duration-500 ${
          isDark
            ? "opacity-100 rotate-0 scale-100"
            : "opacity-0 -rotate-90 scale-50"
        }`}
      />
    </button>
  );
}
