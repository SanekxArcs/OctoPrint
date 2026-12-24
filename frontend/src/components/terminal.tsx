import { CornerDownLeft } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { run } from "@/lib/action"
import { api } from "@/lib/api"
import { useStore } from "@/lib/store"
import { isNoise } from "@/lib/terminal"

export function Terminal() {
  const logs = useStore((s) => s.logs)
  const connected = useStore((s) => s.printer?.flags.operational ?? false)
  const [quiet, setQuiet] = useState(true)
  const [command, setCommand] = useState("")
  const history = useRef<string[]>([])
  const cursor = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  const lines = useMemo(() => (quiet ? logs.filter((l) => !isNoise(l.text)) : logs), [logs, quiet])

  useLayoutEffect(() => {
    // Stay at the bottom unless the user scrolled up to read.
    if (box.current && pinned.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines])

  const send = async () => {
    const text = command.trim()
    if (!text) return
    history.current = [...history.current.filter((h) => h !== text), text].slice(-50)
    cursor.current = history.current.length
    pinned.current = true
    if (await run("Couldn't send the command", () => api.gcode(text))) setCommand("")
  }

  const recall = (delta: number) => {
    const next = Math.min(history.current.length, Math.max(0, cursor.current + delta))
    cursor.current = next
    setCommand(history.current[next] ?? "")
  }

  return (
    <div className="flex h-full flex-col gap-2 px-4 pb-3">
      <div
        ref={box}
        tabIndex={0}
        role="log"
        aria-live="off"
        aria-label="Printer messages"
        className="min-h-0 flex-1 overflow-auto rounded-md border bg-background px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        onScroll={(e) => {
          const el = e.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
      >
        {lines.length ? (
          lines.map((l) => <div key={l.id}>{l.text}</div>)
        ) : (
          <span className="text-muted-foreground">No messages yet.</span>
        )}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <Input
          className="h-8 font-mono text-sm"
          placeholder={connected ? "Send G-code, for example M114" : "Connect the printer to send G-code"}
          aria-label="G-code command"
          autoComplete="off"
          spellCheck={false}
          disabled={!connected}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault()
              recall(e.key === "ArrowUp" ? -1 : 1)
            }
          }}
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!connected || !command.trim()}>
          <CornerDownLeft aria-hidden /> Send
        </Button>
        <Label className="shrink-0 text-sm font-normal">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={quiet}
            onChange={(e) => setQuiet(e.target.checked)}
          />
          Hide status chatter
        </Label>
      </form>
    </div>
  )
}
