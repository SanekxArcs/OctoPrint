import { ChevronDown, LoaderCircle, Plug, Unplug } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { confirm } from "@/components/ask"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { run } from "@/lib/action"
import { api } from "@/lib/api"
import { isJobActive, RESET_HINT, type Phase } from "@/lib/status"
import { useStore } from "@/lib/store"
import type { ConnectionInfo } from "@/lib/types"
import { useStatus } from "@/lib/use-status"
import { cn } from "@/lib/utils"

const dot: Partial<Record<Phase, string>> = {
  offline: "bg-muted-foreground",
  error: "bg-destructive",
  connecting: "bg-warn",
  paused: "bg-warn",
  pausing: "bg-warn",
  cancelling: "bg-warn",
  heating: "bg-nozzle",
}

export function ConnectionMenu() {
  const status = useStatus()
  const needsReset = useStore((s) => s.needsReset)
  const [open, setOpen] = useState(false)
  const connected = status.phase !== "offline" && status.phase !== "error"

  const disconnect = async () => {
    setOpen(false)
    if (
      isJobActive(status.phase) &&
      !(await confirm({
        title: "Disconnect during a print?",
        description: "The print stops where it is and can't be resumed.",
        action: "Disconnect",
        cancel: "Keep printing",
        destructive: true,
      }))
    )
      return
    run("Couldn't disconnect", api.disconnect)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={connected ? "ghost" : "outline"} size="sm" className="gap-2">
          <span
            className={cn("size-2 rounded-full", dot[status.phase] ?? "bg-go")}
            aria-hidden
          />
          {status.label}
          <ChevronDown className="text-muted-foreground" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <PopoverHeader className="mb-3">
          <PopoverTitle>{connected ? "Printer connected" : "Connect the printer"}</PopoverTitle>
          {status.phase === "error" && status.detail && (
            <PopoverDescription className="break-words">{status.detail}</PopoverDescription>
          )}
          {!connected && needsReset && (
            <PopoverDescription className="text-warn">{RESET_HINT}</PopoverDescription>
          )}
        </PopoverHeader>
        {connected ? (
          <Connected onDisconnect={disconnect} />
        ) : (
          <ConnectForm onDone={() => setOpen(false)} />
        )}
      </PopoverContent>
    </Popover>
  )
}

function useConnection() {
  const [info, setInfo] = useState<ConnectionInfo | null>(null)
  useEffect(() => {
    run("Couldn't read the connection options", async () => setInfo(await api.connection()))
  }, [])
  return info
}

function Connected({ onDisconnect }: { onDisconnect: () => void }) {
  const info = useConnection()
  const p = info?.current.parameters ?? {}
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Port</dt>
        <dd>{String(p.port ?? "–")}</dd>
        <dt className="text-muted-foreground">Baud rate</dt>
        <dd>{String(p.baudrate ?? "–")}</dd>
      </dl>
      <Button variant="outline" size="sm" onClick={onDisconnect}>
        <Unplug aria-hidden /> Disconnect
      </Button>
    </div>
  )
}

const LABELS: Record<string, string> = { port: "Port", baudrate: "Baud rate" }
/** Values the serial connector treats as "find out yourself". */
const AUTO: Record<string, string> = { port: "AUTO", baudrate: "0" }

function ConnectForm({ onDone }: { onDone: () => void }) {
  const info = useConnection()
  const id = useId()
  const [values, setValues] = useState<Record<string, string>>({})
  const [profile, setProfile] = useState("")
  const [save, setSave] = useState(false)
  const [busy, setBusy] = useState(false)

  const preferred = info?.options.preferredConnector
  const connector =
    info?.options.connectors.find((c) => c.connector === (preferred?.connector ?? "serial")) ??
    info?.options.connectors[0]

  if (!info || !connector) {
    return <p className="text-sm text-muted-foreground">Looking for printers…</p>
  }

  const fields = Object.entries(connector.parameters)
    .filter((e): e is [string, (string | number)[]] => Array.isArray(e[1]))
    .sort(([a], [b]) => Number(b === "port") - Number(a === "port"))
    .map(([key, list]) => {
      const saved = preferred?.parameters?.[key]
      const auto = AUTO[key]
      const options = list.map(String).filter((o) => o !== auto)
      if (saved != null && saved !== "" && String(saved) !== auto && !options.includes(String(saved)))
        options.unshift(String(saved))
      if (auto) options.unshift(auto)
      const value = values[key] ?? (saved != null && saved !== "" ? String(saved) : options[0])
      return { key, options, value, list, missing: key === "port" && value !== auto && !list.map(String).includes(value) }
    })
  const profileId = profile || info.options.preferredProfile || info.options.profiles[0]?.id || ""
  const missing = fields.find((f) => f.missing)

  const connect = async () => {
    setBusy(true)
    const parameters = Object.fromEntries(
      fields.map((f) => {
        const original = f.list.find((o) => String(o) === f.value)
        return [f.key, original ?? (f.key === "baudrate" ? Number(f.value) : f.value)]
      }),
    )
    const ok = await run("Couldn't connect", () =>
      api.connect({ connector: connector.connector, parameters, printerProfile: profileId, save }),
    )
    setBusy(false)
    if (ok) onDone()
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        connect()
      }}
    >
      {fields.map((f) => (
        <Field
          key={f.key}
          id={`${id}-${f.key}`}
          label={LABELS[f.key] ?? f.key}
          value={f.value}
          onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
          options={f.options.map((o) => ({
            value: o,
            label: o === AUTO[f.key] ? "Detect automatically" : o,
          }))}
        />
      ))}
      {info.options.profiles.length > 1 && (
        <Field
          id={`${id}-profile`}
          label="Printer profile"
          value={profileId}
          onChange={setProfile}
          options={info.options.profiles.map((p) => ({ value: p.id, label: p.name }))}
        />
      )}
      {missing && (
        <p className="text-sm text-warn">
          {missing.value} isn't available. Check that the printer is switched on and the USB cable is
          plugged in.
        </p>
      )}
      <Label className="font-normal">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={save}
          onChange={(e) => setSave(e.target.checked)}
        />
        Remember these settings
      </Label>
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <Plug aria-hidden />}
        Connect
      </Button>
    </form>
  )
}

function Field({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] items-center gap-2">
      <Label htmlFor={id} className="font-normal text-muted-foreground">
        {label}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} size="sm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
