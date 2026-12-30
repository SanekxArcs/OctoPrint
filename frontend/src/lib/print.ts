import { confirm } from "@/components/ask"
import { run } from "./action"
import { api } from "./api"
import { formatDuration } from "./format"
import { getStatus, startsWithPowerOn } from "./status"
import { useStore } from "./store"
import type { FileEntry } from "./types"

export const loadFile = (file: FileEntry) =>
  run("Couldn't load the file", async () => {
    await api.select(file.path, false)
    useStore.setState({ preview: null })
  })

/** Starts a print, switching the printer on first when its socket is off. */
export function startPrint(path: string, start: () => Promise<unknown>) {
  const { printer, progress, temps, power } = useStore.getState()
  const status = getStatus(printer, progress, temps.at(-1))
  return startsWithPowerOn(status, power) ? api.power("print", { path }) : start()
}

/** Loads the file and starts printing it, after one check that the bed is free. */
export async function printFile(file: FileEntry) {
  const time = file.gcodeAnalysis?.estimatedPrintTime
  const ok = await confirm({
    title: `Print ${file.display}?`,
    description: `${time ? `Takes about ${formatDuration(time)}. ` : ""}Make sure the bed is clear before you start.`,
    action: "Print",
  })
  if (!ok) return
  await run("Couldn't start the print", async () => {
    await startPrint(file.path, () => api.select(file.path, true))
    useStore.setState({ preview: null })
  })
}
