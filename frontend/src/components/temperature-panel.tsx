import { Power, Snowflake } from "lucide-react"
import { useState } from "react"
import { Hint } from "@/components/hint"
import { Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { run } from "@/lib/action"
import { api } from "@/lib/api"
import { heaterColor } from "@/lib/heaters"
import { heaterName, isJobActive } from "@/lib/status"
import { useStore } from "@/lib/store"
import type { Reading, TempPreset } from "@/lib/types"
import { useStatus } from "@/lib/use-status"

/** Catches typos such as 2350. The firmware enforces the printer's real limits. */
const MAX_TARGET: Record<string, number> = { bed: 150, chamber: 100 }
const MAX_NOZZLE = 350

export function TemperaturePanel() {
  const status = useStatus()
  const sample = useStore((s) => s.temps.at(-1))
  const presets = useStore((s) => s.presets)
  const connected = useStore((s) => s.printer?.flags.operational ?? false)
  const active = isJobActive(status.phase)
  const heaters = connected && sample ? Object.entries(sample.heaters) : []

  const setAll = (value: (heater: string) => number | undefined) =>
    run("Couldn't set the temperature", async () => {
      for (const [key] of heaters) {
        const target = value(key)
        if (target != null) await api.setTarget(key, target)
      }
    })

  const presetValue = (p: TempPreset) => (key: string) =>
    key === "bed" ? p.bed : key === "chamber" ? p.chamber : key === "tool0" ? p.extruder : undefined

  return (
    <Panel title="Temperature">
      {heaters.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {connected ? "Waiting for the first reading…" : "Shown once the printer is connected."}
        </p>
      ) : (
        <>
          <div className="grid gap-2">
            {heaters.map(([key, reading]) => (
              <HeaterRow key={key} heater={key} reading={reading} locked={active} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <Button
                key={p.name}
                variant="outline"
                size="sm"
                disabled={active}
                title={`Nozzle ${p.extruder} °C, bed ${p.bed} °C`}
                onClick={() => setAll(presetValue(p))}
              >
                {p.name}
              </Button>
            ))}
            <Button variant="outline" size="sm" disabled={active} onClick={() => setAll(() => 0)}>
              <Snowflake aria-hidden /> Cool down
            </Button>
          </div>
        </>
      )}
    </Panel>
  )
}

function HeaterRow({
  heater,
  reading,
  locked,
}: {
  heater: string
  reading: Reading
  locked: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const name = heaterName(heater)
  const max = MAX_TARGET[heater] ?? MAX_NOZZLE
  const target = reading.target ?? 0

  const submit = async () => {
    if (draft === null) return
    const value = draft.trim() === "" ? NaN : Number(draft)
    setDraft(null)
    if (Number.isFinite(value) && value >= 0 && value <= max) {
      await run(`Couldn't set the ${name.toLowerCase()} temperature`, () =>
        api.setTarget(heater, value),
      )
    }
  }

  return (
    <div className="grid grid-cols-[1fr_auto_5.5rem_auto] items-center gap-2">
      <span className="flex items-center gap-2 text-sm">
        <span
          className="size-2.5 rounded-[3px]"
          style={{ background: heaterColor(heater) }}
          aria-hidden
        />
        {name}
      </span>
      <span className="text-xl font-semibold tracking-tight">
        {reading.actual?.toFixed(1) ?? "–"}
        <span className="ml-0.5 text-sm font-normal text-muted-foreground">°C</span>
      </span>
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          step="any"
          aria-label={`${name} target temperature, press Enter to set`}
          title="Type a target and press Enter"
          placeholder="Off"
          className="h-8 pr-7 text-right text-sm [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          value={draft ?? (target > 0 ? String(target) : "")}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
        />
        <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-sm text-muted-foreground">
          °C
        </span>
      </form>
      <Hint text={`Turn ${name.toLowerCase()} heater off`}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Turn ${name.toLowerCase()} heater off`}
          disabled={locked || target === 0}
          onClick={() => run("Couldn't turn the heater off", () => api.setTarget(heater, 0))}
        >
          <Power />
        </Button>
      </Hint>
    </div>
  )
}
