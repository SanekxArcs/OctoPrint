import type { Job, PowerState, PrinterState, Progress, TempSample } from "./types"

export type Phase =
  | "offline"
  | "error"
  | "connecting"
  | "ready"
  | "heating"
  | "printing"
  | "pausing"
  | "paused"
  | "cancelling"
  | "finishing"

export interface Status {
  phase: Phase
  label: string
  /** One sentence of extra context, when there is something worth saying. */
  detail: string | null
}

/**
 * An emergency stop halts the firmware until the board restarts. A board that is also
 * powered over USB keeps running (and stays halted) when only the mains is switched off.
 */
export const RESET_HINT =
  "After an emergency stop the printer has to be reset. Press its Reset button, or switch it off and unplug its USB cable for 10 seconds. Then connect again."

/** Below this temperature most firmwares refuse to extrude. */
export const MIN_EXTRUDE_TEMP = 170

export const heaterName = (key: string) => {
  if (key === "bed") return "Bed"
  if (key === "chamber") return "Chamber"
  const n = Number(key.replace("tool", ""))
  return n > 0 ? `Nozzle ${n + 1}` : "Nozzle"
}

/** The heater still furthest from its target, or null when everything is up to temperature. */
export function heatingUp(sample: TempSample | undefined) {
  if (!sample) return null
  let worst: { key: string; actual: number; target: number } | null = null
  for (const [key, r] of Object.entries(sample.heaters)) {
    if (!r.target || r.actual == null || r.target - r.actual < 3) continue
    if (!worst || r.target - r.actual > worst.target - worst.actual) {
      worst = { key, actual: r.actual, target: r.target }
    }
  }
  return worst
}

export function getStatus(
  printer: PrinterState | null,
  progress: Progress | null,
  sample: TempSample | undefined,
): Status {
  if (!printer) return { phase: "connecting", label: "Loading", detail: null }
  const f = printer.flags
  const heating = heatingUp(sample)
  const heatingText =
    heating &&
    `${heaterName(heating.key)} at ${heating.actual.toFixed(0)} of ${heating.target.toFixed(0)} °C`

  if (f.error) {
    return { phase: "error", label: "Connection lost", detail: printer.error || printer.text }
  }
  if (f.closedOrError) return { phase: "offline", label: "Not connected", detail: null }
  if (f.cancelling) {
    return {
      phase: "cancelling",
      label: "Cancelling",
      detail: heatingText
        ? `The printer finishes heating before it can stop. ${heatingText}.`
        : "Waiting for the printer to finish its current move.",
    }
  }
  if (f.finishing) return { phase: "finishing", label: "Finishing", detail: null }
  if (f.pausing) {
    return {
      phase: "pausing",
      label: "Pausing",
      detail: heatingText
        ? `The printer finishes heating before it can pause. ${heatingText}.`
        : "Waiting for the printer to finish its current move.",
    }
  }
  if (f.paused) return { phase: "paused", label: "Paused", detail: null }
  if (f.printing) {
    // Only the start of a job waits for heaters; later dips are normal regulation.
    if (heatingText && (progress?.completion ?? 0) < 0.5) {
      return { phase: "heating", label: "Heating", detail: heatingText }
    }
    return { phase: "printing", label: "Printing", detail: null }
  }
  if (f.operational) return { phase: "ready", label: "Ready", detail: null }
  return { phase: "connecting", label: "Connecting", detail: printer.text }
}

export const isJobActive = (phase: Phase) =>
  ["heating", "printing", "pausing", "paused", "cancelling", "finishing"].includes(phase)

/** The socket is off, so starting a print switches the printer on and connects it first. */
export const startsWithPowerOn = (status: Status, power: PowerState | null) =>
  power?.on === false && !power.starting && !isJobActive(status.phase)

export const canPrint = (status: Status, power: PowerState | null) =>
  !power?.starting && (status.phase === "ready" || startsWithPowerOn(status, power))

/** Why printing can't start right now, or null when it can. */
export function printBlocker(
  status: Status,
  job: Job | null,
  power: PowerState | null = null,
): string | null {
  if (power?.starting) return "Switching the printer on. The print starts by itself."
  if (startsWithPowerOn(status, power)) {
    return job?.file.path ? null : "The printer is off. Print a file and it switches on by itself."
  }
  switch (status.phase) {
    case "offline":
    case "error":
      return "Connect the printer to start printing."
    case "connecting":
      return "Waiting for the printer to connect."
    case "ready":
      return job?.file.path ? null : "Pick a file and load it to print."
    default:
      return status.detail ?? `${status.label}.`
  }
}
