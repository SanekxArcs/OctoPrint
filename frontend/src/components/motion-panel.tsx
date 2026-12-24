import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  House,
} from "lucide-react"
import { useState, type ReactNode } from "react"
import { Hint } from "@/components/hint"
import { Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { run } from "@/lib/action"
import { api } from "@/lib/api"
import { MIN_EXTRUDE_TEMP } from "@/lib/status"
import { useStore } from "@/lib/store"
import { useStatus } from "@/lib/use-status"

const STEPS = ["0.1", "1", "10", "100"]

export function MotionPanel() {
  const status = useStatus()
  const connected = useStore((s) => s.printer?.flags.operational ?? false)
  const nozzle = useStore((s) => s.temps.at(-1)?.heaters.tool0?.actual ?? 0)
  const [step, setStep] = useState("10")
  const [length, setLength] = useState("5")

  // OctoPrint refuses to move the head during a print, except while it is paused.
  const canMove = status.phase === "ready" || status.phase === "paused"
  const cold = nozzle < MIN_EXTRUDE_TEMP
  const mm = Number(length)
  const validLength = mm > 0 && mm <= 100

  const jog = (axis: "x" | "y" | "z", dir: 1 | -1) =>
    run("Couldn't move the printer", () => api.jog({ [axis]: dir * Number(step) }))
  const extrude = (dir: 1 | -1) =>
    run("Couldn't move the filament", () => api.extrude(dir * mm))

  const key = (label: string, icon: ReactNode, onClick: () => void, className = "") => (
    <Hint text={label}>
      <Button
        variant="secondary"
        size="icon"
        className={`w-full ${className}`}
        aria-label={label}
        disabled={!canMove}
        onClick={onClick}
      >
        {icon}
      </Button>
    </Hint>
  )

  return (
    <Panel
      title="Move"
      actions={
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-muted-foreground"
          disabled={!canMove}
          onClick={() => run("Couldn't release the motors", () => api.gcode("M84"))}
        >
          Release motors
        </Button>
      }
    >
      <div className="grid grid-cols-[3fr_1fr] gap-x-5">
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Move head">
          <span />
          {key("Move Y +", <ArrowUp />, () => jog("y", 1))}
          <span />
          {key("Move X −", <ArrowLeft />, () => jog("x", -1))}
          {key("Home X and Y", <House />, () => run("Couldn't home", () => api.home(["x", "y"])))}
          {key("Move X +", <ArrowRight />, () => jog("x", 1))}
          <span />
          {key("Move Y −", <ArrowDown />, () => jog("y", -1))}
          <span />
        </div>
        <div className="grid gap-1.5" role="group" aria-label="Move Z">
          {key("Move Z +", <ArrowUpFromLine />, () => jog("z", 1))}
          {key("Home Z", <House />, () => run("Couldn't home", () => api.home(["z"])))}
          {key("Move Z −", <ArrowDownToLine />, () => jog("z", -1))}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">Step, mm</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={step}
          onValueChange={(v) => v && setStep(v)}
          aria-label="Step in millimetres"
        >
          {STEPS.map((s) => (
            <ToggleGroupItem
              key={s}
              value={s}
              className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              {s}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="mt-3 flex items-center gap-1.5">
        <Input
          type="number"
          min={0.1}
          max={100}
          step="any"
          className="h-8 w-20 text-right text-sm"
          value={length}
          onChange={(e) => setLength(e.target.value)}
          aria-label="Filament length in millimetres"
        />
        <span className="mr-auto text-sm text-muted-foreground">mm</span>
        <Button
          variant="outline"
          size="sm"
          disabled={!canMove || cold || !validLength}
          onClick={() => extrude(-1)}
        >
          Retract
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!canMove || cold || !validLength}
          onClick={() => extrude(1)}
        >
          Extrude
        </Button>
      </div>
      {canMove && cold && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          Heat the nozzle above {MIN_EXTRUDE_TEMP} °C to move filament.
        </p>
      )}

      <div className="mt-4 grid gap-3">
        <Tune
          label="Fan"
          min={0}
          max={100}
          initial={0}
          disabled={!connected}
          send={(v) => api.gcode(v ? `M106 S${Math.round(v * 2.55)}` : "M107")}
        />
        <Tune
          label="Speed"
          min={50}
          max={200}
          initial={100}
          disabled={!connected}
          send={(v) => api.feedrate(v)}
        />
        <Tune
          label="Flow"
          min={75}
          max={125}
          initial={100}
          disabled={!connected}
          send={(v) => api.flowrate(v)}
        />
      </div>
    </Panel>
  )
}

/**
 * The printer doesn't report these values back, so until one is set here the
 * row shows "–" instead of pretending to know it.
 */
function Tune({
  label,
  min,
  max,
  initial,
  disabled,
  send,
}: {
  label: string
  min: number
  max: number
  initial: number
  disabled: boolean
  send: (v: number) => Promise<unknown>
}) {
  const [sent, setSent] = useState<number | null>(null)
  const [draft, setDraft] = useState<number | null>(null)
  const value = draft ?? sent
  return (
    <div className="grid grid-cols-[3.5rem_1fr_3rem] items-center gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Slider
        aria-label={label}
        aria-valuetext={value == null ? "Not set here yet" : `${value}%`}
        min={min}
        max={max}
        step={5}
        disabled={disabled}
        value={[value ?? initial]}
        onValueChange={([v]) => setDraft(v)}
        onValueCommit={async ([v]) => {
          if (await run(`Couldn't set the ${label.toLowerCase()}`, () => send(v))) setSent(v)
          setDraft(null)
        }}
      />
      <span className="text-right">{value == null ? "–" : `${value}%`}</span>
    </div>
  )
}
