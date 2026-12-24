import { confirm } from "@/components/ask"
import { run } from "./action"
import { api } from "./api"
import { formatDuration } from "./format"
import { useStore } from "./store"
import type { FileEntry } from "./types"

export const loadFile = (file: FileEntry) =>
  run("Couldn't load the file", async () => {
    await api.select(file.path, false)
    useStore.setState({ preview: null })
  })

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
    await api.select(file.path, true)
    useStore.setState({ preview: null })
  })
}
