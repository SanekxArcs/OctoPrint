import { useSyncExternalStore } from "react"

export type Theme = "system" | "light" | "dark"

const KEY = "dashboard-theme"
const media = matchMedia("(prefers-color-scheme: dark)")
const listeners = new Set<() => void>()

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return v === "light" || v === "dark" ? v : "system"
  } catch {
    return "system"
  }
}

let theme = read()
const isDark = () => theme === "dark" || (theme === "system" && media.matches)

function apply() {
  document.documentElement.classList.toggle("dark", isDark())
  listeners.forEach((l) => l())
}

media.addEventListener("change", apply)
addEventListener("storage", (e) => {
  if (e.key !== KEY) return
  theme = read()
  apply()
})

export function setTheme(next: Theme) {
  theme = next
  try {
    if (next === "system") localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  apply()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const useTheme = () => useSyncExternalStore(subscribe, () => theme)
export const useIsDark = () => useSyncExternalStore(subscribe, isDark)
