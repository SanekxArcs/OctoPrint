export interface PrinterFlags {
  operational: boolean
  printing: boolean
  cancelling: boolean
  pausing: boolean
  resuming: boolean
  finishing: boolean
  closedOrError: boolean
  error: boolean
  paused: boolean
  ready: boolean
}

export interface PrinterState {
  text: string
  flags: PrinterFlags
  error?: string
}

export interface JobFile {
  name: string | null
  path: string | null
  display: string | null
  origin: string | null
  size: number | null
  date: number | null
}

export interface Job {
  file: JobFile
  estimatedPrintTime: number | null
  filament: Record<string, { length?: number; volume?: number }> | null
}

export interface Progress {
  completion: number | null
  filepos: number | null
  printTime: number | null
  printTimeLeft: number | null
}

export interface Reading {
  actual: number | null
  target: number | null
}

/** One temperature sample: `time` plus one Reading per heater (tool0, bed, chamber). */
export interface TempSample {
  time: number
  heaters: Record<string, Reading>
}

export interface FileEntry {
  name: string
  display: string
  path: string
  origin: string
  type: "folder" | "machinecode" | "model" | string
  date?: number | null
  size?: number | null
  children?: FileEntry[]
  refs?: Record<string, string>
  gcodeAnalysis?: {
    estimatedPrintTime?: number | null
    filament?: Record<string, { length?: number | null }>
  } | null
  prints?: {
    success: number
    failure: number
    last?: { success: boolean; date: number; printTime?: number | null } | null
  } | null
}

export interface TempPreset {
  name: string
  extruder: number
  bed: number
  chamber?: number
}

export interface PrinterProfile {
  id: string
  name: string
  current?: boolean
  default?: boolean
  heatedBed: boolean
  heatedChamber: boolean
  extruder: { count: number; sharedNozzle: boolean }
  volume: {
    width: number
    depth: number
    height: number
    origin: "lowerleft" | "center"
    formFactor: "rectangular" | "circular"
  }
}

/** State of the Power Socket plugin. */
export interface PowerState {
  configured: boolean
  /** null while the socket can't be reached. */
  on: boolean | null
  error: string | null
  autoOff: boolean
  /** A print finished and the socket switches off once the nozzle has cooled. */
  armed: boolean
  coolTemp: number
  /** The printer is being switched on for a print. */
  starting: boolean
  startError: string | null
}

export interface ConnectionInfo {
  current: {
    state: string
    connector: string | null
    parameters: Record<string, unknown> | null
    profile: string | null
  }
  options: {
    connectors: { connector: string; name: string; parameters: Record<string, unknown> }[]
    profiles: { id: string; name: string }[]
    preferredConnector: { connector: string; parameters: Record<string, unknown> } | null
    preferredProfile: string | null
  }
}
