import { describe, expect, it, vi } from "vitest"
import { listFiles } from "./files"
import { formatBytes, formatDuration } from "./format"
import { canPrint, getStatus, printBlocker } from "./status"
import { applyState, onEvent } from "./socket"
import { useStore } from "./store"
import { isNoise } from "./terminal"
import type { FileEntry, Job, PowerState, PrinterFlags, PrinterState, TempSample } from "./types"

// api.ts reads window when it loads, and these tests run in plain Node.
vi.hoisted(() => vi.stubGlobal("window", globalThis))

const printer = (flags: Partial<PrinterFlags>, text = ""): PrinterState => ({
  text,
  flags: {
    operational: true,
    printing: false,
    cancelling: false,
    pausing: false,
    resuming: false,
    finishing: false,
    closedOrError: false,
    error: false,
    paused: false,
    ready: false,
    ...flags,
  },
})
const sample = (actual: number, target: number): TempSample => ({
  time: 0,
  heaters: { tool0: { actual: 20, target: 0 }, bed: { actual, target } },
})
const job = (path: string | null) => ({ file: { path } }) as Job

describe("reset hint after an emergency stop", () => {
  const needsReset = () => useStore.getState().needsReset
  const online = { state: printer({ ready: true }) }
  it("stays until the printer connects again", () => {
    expect(needsReset()).toBe(false)
    onEvent("EStop", {})
    applyState(online, false) // a late update from before the stop
    applyState({ state: printer({ operational: false, closedOrError: true }) }, true)
    expect(needsReset()).toBe(true)
    onEvent("Connected", {})
    expect(needsReset()).toBe(false)
  })
  it("goes away when the page opens with the printer connected", () => {
    onEvent("EStop", {})
    applyState(online, true)
    expect(needsReset()).toBe(false)
  })
})

describe("status", () => {
  it("explains a cancel that waits for the bed to heat", () => {
    const s = getStatus(printer({ cancelling: true, printing: true }), null, sample(62, 75))
    expect(s.phase).toBe("cancelling")
    expect(printBlocker(s, job("a.gcode"))).toContain("Bed at 62 of 75 °C")
  })
  it("calls the start of a job heating, but not a later temperature dip", () => {
    const progress = { completion: 0, filepos: 0, printTime: 1, printTimeLeft: null }
    expect(getStatus(printer({ printing: true }), progress, sample(30, 60)).phase).toBe("heating")
    expect(
      getStatus(printer({ printing: true }), { ...progress, completion: 40 }, sample(55, 60)).phase,
    ).toBe("printing")
  })
  it("allows printing only when ready with a file", () => {
    const ready = getStatus(printer({ ready: true }), null, undefined)
    expect(printBlocker(ready, job("a.gcode"))).toBeNull()
    expect(printBlocker(ready, job(null))).toMatch(/load/)
    const off = getStatus(printer({ operational: false, closedOrError: true }), null, undefined)
    expect(printBlocker(off, job("a.gcode"))).toMatch(/Connect/)
  })
  it("allows printing with the socket off, because that switches the printer on", () => {
    const off = getStatus(printer({ operational: false, closedOrError: true }), null, undefined)
    const power = { configured: true, on: false, starting: false } as PowerState
    expect(canPrint(off, power)).toBe(true)
    expect(printBlocker(off, job("a.gcode"), power)).toBeNull()
    expect(canPrint(off, { ...power, starting: true })).toBe(false)
    expect(canPrint(off, { ...power, on: true })).toBe(false)
    expect(canPrint(off, { ...power, on: null })).toBe(false)
    const printing = getStatus(printer({ printing: true }), null, undefined)
    expect(canPrint(printing, power)).toBe(false)
  })
})

describe("files", () => {
  const file = (path: string, date: number): FileEntry => ({
    name: path.split("/").at(-1)!,
    display: path.split("/").at(-1)!,
    path,
    origin: "local",
    type: "machinecode",
    date,
  })
  const tree: FileEntry[] = [
    file("old.gcode", 1),
    { ...file("parts", 0), type: "folder", children: [file("parts/new.gcode", 9)] },
    file("mid.gcode", 5),
  ]
  const paths = (l: FileEntry[]) => l.map((f) => f.path)
  it("lists folders first, then newest", () => {
    expect(paths(listFiles(tree, "", "", "date"))).toEqual(["parts", "mid.gcode", "old.gcode"])
    expect(paths(listFiles(tree, "parts", "", "date"))).toEqual(["parts/new.gcode"])
  })
  it("searches inside folders", () => {
    expect(paths(listFiles(tree, "", "NEW", "date"))).toEqual(["parts/new.gcode"])
  })
})

it("formats", () => {
  expect(formatDuration(5535)).toBe("1 h 32 min")
  expect(formatDuration(3599)).toBe("1 h 0 min")
  expect(formatDuration(20)).toBe("< 1 min")
  expect(formatBytes(3589864)).toBe("3.6 MB")
})

it("hides polling but keeps real messages in the terminal", () => {
  for (const l of [">>> M105", "<<< ok", "<<< ok T:21.3 /0.0 B:21.3 /0.0", "<<<  T:200 /235", "Send: N5 M105*12", "<<< wait"])
    expect(isNoise(l), l).toBe(true)
  for (const l of [">>> M104 S200", "<<< X:10.00 Y:0.00", "<<< echo:busy: processing", "<<< Error:Thermal Runaway", "Changing monitoring state"])
    expect(isNoise(l), l).toBe(false)
})
