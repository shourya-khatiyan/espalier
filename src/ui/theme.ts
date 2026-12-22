/** Light and dark theme: the user's choice, falling back to Windows' setting. */
import { useEffect, useState } from "react";

export type Theme = "system" | "dark" | "light";

const KEY = "espalier.theme";
const query = () => window.matchMedia("(prefers-color-scheme: dark)");

/** The theme to show for a choice: "system" follows `prefersDark`. */
export function resolveTheme(choice: Theme, prefersDark: boolean): "dark" | "light" {
  return choice === "system" ? (prefersDark ? "dark" : "light") : choice;
}

/** Reads the saved choice; anything unknown means "system". */
export function savedTheme(): Theme {
  const v = localStorage.getItem(KEY);
  return v === "dark" || v === "light" ? v : "system";
}

/** The shown theme, the choice, and a setter that saves it. Keeps `<html data-theme>` in step and follows Windows changes. */
export function useTheme(): ["dark" | "light", Theme, (t: Theme) => void] {
  const [choice, setChoice] = useState<Theme>(savedTheme);
  const [prefersDark, setPrefersDark] = useState(() => query().matches);
  useEffect(() => {
    const q = query();
    const onChange = () => setPrefersDark(q.matches);
    q.addEventListener("change", onChange);
    return () => q.removeEventListener("change", onChange);
  }, []);
  const shown = resolveTheme(choice, prefersDark);
  useEffect(() => {
    document.documentElement.dataset.theme = shown;
  }, [shown]);
  const set = (t: Theme) => {
    localStorage.setItem(KEY, t);
    setChoice(t);
  };
  return [shown, choice, set];
}
