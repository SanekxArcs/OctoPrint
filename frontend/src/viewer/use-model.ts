import { useEffect, useState } from "react"
import { downloadUrl } from "@/lib/api"
import type { Model } from "./scene"

export type ModelState =
  | { status: "empty" }
  | { status: "loading"; percent: number }
  | { status: "ready"; model: Model }
  | { status: "error"; message: string }

type WorkerMessage =
  | { type: "progress"; pct: number }
  | { type: "error"; message: string }
  | ({ type: "done" } & Model)

/** Downloads and parses a G-code file in a worker. `version` changes when the file does. */
export function useModel(path: string | null, version: string): ModelState {
  const [state, setState] = useState<ModelState>({ status: "empty" })

  useEffect(() => {
    if (!path) {
      setState({ status: "empty" })
      return
    }
    setState({ status: "loading", percent: 0 })
    const worker = new Worker(new URL("./gcode.worker.js", import.meta.url), { type: "module" })
    worker.onmessage = (ev: MessageEvent<WorkerMessage>) => {
      const m = ev.data
      if (m.type === "progress") {
        setState({ status: "loading", percent: m.pct })
        return
      }
      worker.terminate()
      if (m.type === "error") setState({ status: "error", message: m.message })
      else if (!m.ext.count) {
        setState({ status: "error", message: "This file has no extrusion moves to show." })
      } else setState({ status: "ready", model: m })
    }
    worker.onerror = (e) => setState({ status: "error", message: e.message || "Parser crashed." })
    const url = new URL(downloadUrl(path), location.href)
    url.searchParams.set("v", version)
    worker.postMessage({ url: url.href, size: 0, filamentDiameter: 1.75 })
    return () => worker.terminate()
  }, [path, version])

  return state
}
