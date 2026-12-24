import { describe, expect, it } from "vitest"
import { listFiles } from "./files"
import { formatBytes, formatDuration } from "./format"
import { getStatus, printBlocker } from "./status"
import { isNoise } from "./terminal"
import type { FileEntry, Job, PrinterFlags, PrinterState, TempSample } from "./types"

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
