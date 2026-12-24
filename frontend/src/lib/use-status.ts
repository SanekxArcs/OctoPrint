import { useMemo } from "react"
import { getStatus } from "./status"
import { useStore } from "./store"

export function useStatus() {
  const printer = useStore((s) => s.printer)
  const progress = useStore((s) => s.progress)
  const sample = useStore((s) => s.temps.at(-1))
  return useMemo(() => getStatus(printer, progress, sample), [printer, progress, sample])
}
