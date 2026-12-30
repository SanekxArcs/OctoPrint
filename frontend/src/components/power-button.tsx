import { Power } from "lucide-react"
import { toast } from "sonner"
import { confirm } from "@/components/ask"
import { Hint } from "@/components/hint"
import { Button } from "@/components/ui/button"
import { run } from "@/lib/action"
import { api, ApiError } from "@/lib/api"
import { isJobActive } from "@/lib/status"
import { useStore } from "@/lib/store"
import { useStatus } from "@/lib/use-status"
import { cn } from "@/lib/utils"
import { useState } from "react"

async function powerOff() {
  try {
    await api.power("off")
  } catch (e) {
    // 428: allowed, but only after a confirmation (hot or unknown nozzle temperature).
    if (!(e instanceof ApiError && e.status === 428)) {
      toast.error("Couldn't switch the printer off", { description: (e as Error).message })
      return
    }
    const ok = await confirm({
      title: "Switch the printer off now?",
      description: `${e.message} Without power the hotend fan stops, and a hot nozzle can clog.`,
      action: "Switch off",
      destructive: true,
    })
    if (ok) await run("Couldn't switch the printer off", () => api.power("off", { force: true }))
  }
}

/** Mains socket of the printer. Shown only when the Power Socket plugin is set up. */
export function PowerButton() {
  const power = useStore((s) => s.power)
  const active = isJobActive(useStatus().phase)
  const [busy, setBusy] = useState(false)
  if (!power?.configured) return null

  const { on } = power
  const label = power.starting ? "Starting" : on == null ? "Socket offline" : on ? "Power on" : "Power off"
  const hint =
    on == null
      ? `The socket doesn't respond. ${power.error ?? ""}`
      : on && active
        ? "Can't switch off during a print"
        : on
          ? "Switch the printer off"
          : "Switch the printer on"

  const toggle = async () => {
    setBusy(true)
    if (on) await powerOff()
    else await run("Couldn't switch the printer on", () => api.power("on"))
    setBusy(false)
  }

  return (
    <>
      {power.armed && (
        <Hint text={`Switches off when the nozzle is below ${power.coolTemp} °C. Click to keep it on.`}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => run("Couldn't keep the printer on", () => api.power("keep_on"))}
          >
            Keep on
          </Button>
        </Hint>
      )}
      <Hint text={hint}>
        {/* aria-disabled keeps the tooltip that explains why it can't be used. */}
        <Button
          variant="outline"
          size="sm"
          aria-label={`${label}. ${hint}`}
          aria-disabled={busy || on == null || (on && active)}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onClick={() => {
            if (!busy && on != null && !(on && active)) toggle()
          }}
        >
          <Power className={cn(on && "text-green-600 dark:text-green-400")} aria-hidden />
          <span className="max-sm:sr-only">{label}</span>
        </Button>
      </Hint>
    </>
  )
}
