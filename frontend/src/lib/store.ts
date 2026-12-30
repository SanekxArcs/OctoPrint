import { create } from "zustand"
import type {
  FileEntry,
  Job,
  PowerState,
  PrinterProfile,
  PrinterState,
  Progress,
  TempPreset,
  TempSample,
} from "./types"

export const MAX_LOG_LINES = 1000
/** OctoPrint itself keeps 30 minutes of history. */
export const TEMP_HISTORY_S = 30 * 60

export type Link = "connecting" | "online" | "offline"

export interface LogLine {
  id: number
  text: string
}

interface Store {
  /** Connection between this page and the OctoPrint server (not the printer). */
  link: Link
  user: string | null
  printer: PrinterState | null
  job: Job | null
  progress: Progress | null
  temps: TempSample[]
  logs: LogLine[]
  files: FileEntry[]
  filesLoaded: boolean
  usage: { free: number; total: number } | null
  presets: TempPreset[]
  profile: PrinterProfile | null
  /** null when the Power Socket plugin is not installed. */
  power: PowerState | null
  /** An emergency stop halted the firmware and the printer has not connected since. */
  needsReset: boolean
  /** File opened in the 3D view without loading it for printing. null = show the loaded file. */
  preview: string | null
}

const NEEDS_RESET_KEY = "dashboard.needsReset"

function loadNeedsReset() {
  try {
    return localStorage.getItem(NEEDS_RESET_KEY) != null
  } catch {
    return false // no storage: the hint just doesn't survive a reload
  }
}

export function setNeedsReset(needsReset: boolean) {
  if (useStore.getState().needsReset === needsReset) return
  useStore.setState({ needsReset })
  try {
    if (needsReset) localStorage.setItem(NEEDS_RESET_KEY, "1")
    else localStorage.removeItem(NEEDS_RESET_KEY)
  } catch {
    // see loadNeedsReset
  }
}

export const useStore = create<Store>(() => ({
  link: "connecting",
  user: null,
  printer: null,
  job: null,
  progress: null,
  temps: [],
  logs: [],
  files: [],
  filesLoaded: false,
  usage: null,
  presets: [],
  profile: null,
  power: null,
  needsReset: loadNeedsReset(),
  preview: null,
}))

let nextLogId = 0
export const toLogLines = (lines: string[]): LogLine[] =>
  lines.map((text) => ({ id: nextLogId++, text }))

export function findFile(files: FileEntry[], path: string): FileEntry | null {
  for (const f of files) {
    if (f.path === path) return f
    if (f.children && path.startsWith(f.path + "/")) {
      const hit = findFile(f.children, path)
      if (hit) return hit
    }
  }
  return null
}
