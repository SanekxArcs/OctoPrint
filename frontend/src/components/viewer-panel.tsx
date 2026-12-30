import { Layers2, Maximize, Play, Route, SwatchBook, Undo2 } from "lucide-react"
import { Slider as SliderPrimitive } from "radix-ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { Hint } from "@/components/hint"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Toggle } from "@/components/ui/toggle"
import { formatDuration } from "@/lib/format"
import { loadFile, printFile } from "@/lib/print"
import { canPrint, isJobActive } from "@/lib/status"
import { findFile, useStore } from "@/lib/store"
import { useIsDark } from "@/lib/theme"
import { useStatus } from "@/lib/use-status"
import { GcodeScene, layerOfSegment, partBounds, printedSegments, usedFeatures, type Model } from "@/viewer/scene"
import { useModel } from "@/viewer/use-model"

/** The tooltip wrapper overwrites data-state, so the pressed look keys off ARIA. */
const PRESSED = "aria-pressed:bg-primary aria-pressed:text-primary-foreground"

export function ViewerPanel() {
  const job = useStore((s) => s.job?.file ?? null)
  const preview = useStore((s) => s.preview)
  const files = useStore((s) => s.files)
  const filepos = useStore((s) => s.progress?.filepos ?? null)
  const profile = useStore((s) => s.profile)
  const status = useStatus()
  const printable = useStore((s) => canPrint(status, s.power))
  const dark = useIsDark()

  const jobPath = job?.origin === "local" ? job.path : null
  const path = preview ?? jobPath
  const isJob = path !== null && path === jobPath
  const entry = useMemo(() => (path ? findFile(files, path) : null), [files, path])
  const version = String((isJob ? job?.date : entry?.date) ?? "")
  const state = useModel(path, version)
  const model = state.status === "ready" ? state.model : null

  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<GcodeScene | null>(null)
  const [webglError, setWebglError] = useState(false)
  /** null = follow: the print while printing, otherwise the top layer. */
  const [picked, setPicked] = useState<number | null>(null)
  const [single, setSingle] = useState(false)
  const [travel, setTravel] = useState(false)

  const active = isJobActive(status.phase)
  const printed =
    model && isJob && active ? (filepos == null ? 0 : printedSegments(model, filepos)) : null
  const top = model ? model.layers.z.length - 1 : 0
  const following = model && printed != null ? layerOfSegment(model, Math.max(printed - 1, 0)) : top
  const layer = Math.min(picked ?? following, top)

  useEffect(() => {
    try {
      scene.current = new GcodeScene(host.current!)
    } catch {
      setWebglError(true)
    }
    return () => {
      scene.current?.dispose()
      scene.current = null
    }
  }, [])
  useEffect(() => scene.current?.setTheme(dark), [dark])
  useEffect(() => scene.current?.setProfile(profile), [profile])
  useEffect(() => {
    scene.current?.setModel(model)
    setPicked(null)
  }, [model])
  useEffect(() => {
    scene.current?.update({ layer, single, travel, printed })
  }, [model, layer, single, travel, printed])

  return (
    <section aria-label="3D view" className="relative flex min-h-0 flex-1 bg-viewer">
      <div ref={host} className="relative min-w-0 flex-1 overflow-hidden" />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 pr-20">
        <div className="min-w-0 text-sm">
          {path && (
            <p className="truncate font-medium">
              {entry?.display ?? job?.display ?? path.split("/").at(-1)}
            </p>
          )}
          {model?.bounds && <Facts model={model} time={entry?.gcodeAnalysis?.estimatedPrintTime} />}
        </div>
        {preview && !isJob && (
          <div className="pointer-events-auto flex shrink-0 gap-1.5">
            {jobPath && (
              <Button
                variant="outline"
                size="sm"
                className="bg-card dark:bg-card"
                onClick={() => useStore.setState({ preview: null })}
              >
                <Undo2 aria-hidden /> {active ? "Back to print" : "Back to loaded file"}
              </Button>
            )}
            {printable && entry && (
              <>
                {status.phase === "ready" && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="bg-card dark:bg-card"
                    onClick={() => loadFile(entry)}
                  >
                    Load
                  </Button>
                )}
                <Button
                  size="sm"
                  className="bg-go text-go-foreground hover:bg-go/90"
                  onClick={() => printFile(entry)}
                >
                  <Play aria-hidden /> Print
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-0 grid place-items-center px-16">
        <p role="status" className="max-w-72 text-center text-sm text-muted-foreground">
          {webglError
            ? "3D view needs WebGL, which this browser has turned off."
            : state.status === "empty"
              ? "Pick a file to see it here."
              : state.status === "loading"
                ? `Reading G-code… ${state.percent.toFixed(0)}%`
                : state.status === "error"
                  ? `Can't show this file. ${state.message}`
                  : ""}
        </p>
      </div>

      {model && (
        <div className="absolute bottom-3 left-3 flex gap-0.5 rounded-lg border bg-card p-0.5">
          <Hint text="Fit to view">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Fit to view"
              onClick={() => scene.current?.resetView()}
            >
              <Maximize />
            </Button>
          </Hint>
          <Hint text="Only this layer">
            <Toggle size="sm" className={PRESSED} pressed={single} onPressedChange={setSingle} aria-label="Only this layer">
              <Layers2 />
            </Toggle>
          </Hint>
          <Hint text="Travel moves">
            <Toggle size="sm" className={PRESSED} pressed={travel} onPressedChange={setTravel} aria-label="Travel moves">
              <Route />
            </Toggle>
          </Hint>
          <Popover>
            <Hint text="Colours">
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="What the colours mean">
                  <SwatchBook />
                </Button>
              </PopoverTrigger>
            </Hint>
            <PopoverContent align="start" side="top" className="w-auto p-3">
              <ul className="grid gap-1 text-sm">
                {usedFeatures(model).map((f) => (
                  <li key={f.name} className="flex items-center gap-2">
                    <span
                      className="size-3 rounded-[3px] border"
                      style={{ background: `#${f.color.toString(16).padStart(6, "0")}` }}
                    />
                    {f.name}
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        </div>
      )}

      {model && (
        <LayerRuler
          model={model}
          layer={layer}
          printedLayer={printed != null ? following : null}
          canFollow={picked !== null && printed != null}
          onPick={setPicked}
        />
      )}
    </section>
  )
}

function Facts({ model, time }: { model: Model; time?: number | null }) {
  const b = useMemo(() => partBounds(model)!, [model])
  const size = [b.maxX - b.minX, b.maxY - b.minY, b.maxZ].map((n) => n.toFixed(1)).join(" × ")
  return (
    <p className="text-muted-foreground">
      {size} mm, {(model.stats.filament / 1000).toFixed(1)} m of filament
      {time ? `, ${formatDuration(time)}` : ""}
    </p>
  )
}

/** Vertical ruler in real millimetres: the part's height is the scale. */
function LayerRuler({
  model,
  layer,
  printedLayer,
  canFollow,
  onPick,
}: {
  model: Model
  layer: number
  printedLayer: number | null
  canFollow: boolean
  onPick: (layer: number | null) => void
}) {
  const { z } = model.layers
  const top = z.length - 1
  const ticks = useMemo(() => {
    const height = z[top]
    const step = [1, 2, 5, 10, 20, 50, 100].find((s) => height / s <= 8) ?? 100
    const out: { mm: number; at: number }[] = []
    for (let mm = 0, i = 0; mm <= height; mm += step) {
      while (i < top && z[i] < mm) i++
      out.push({ mm, at: top ? (i / top) * 100 : 0 })
    }
    return out
  }, [z, top])

  return (
    <div className="flex w-16 shrink-0 flex-col items-center gap-2 border-l bg-card py-3 text-xs">
      <div className="text-center">
        <p className="text-sm font-semibold">{z[layer].toFixed(2)}</p>
        <p className="text-muted-foreground">mm</p>
      </div>
      <SliderPrimitive.Root
        orientation="vertical"
        min={0}
        max={Math.max(top, 1)}
        disabled={top === 0}
        value={[layer]}
        onValueChange={([v]) => onPick(v)}
        className="relative my-1.5 flex min-h-0 w-full flex-1 touch-none justify-center select-none"
      >
        <div className="absolute inset-y-0 left-0 w-5 text-right text-muted-foreground" aria-hidden>
          {ticks.map((t) => (
            <span
              key={t.mm}
              className="absolute right-0 translate-y-1/2 leading-none"
              style={{ bottom: `${t.at}%` }}
            >
              {t.mm}
            </span>
          ))}
        </div>
        <SliderPrimitive.Track className="relative h-full w-1.5 rounded-full bg-muted">
          {printedLayer != null && top > 0 && (
            <span
              className="absolute inset-x-0 bottom-0 rounded-full bg-go"
              style={{ height: `${(printedLayer / top) * 100}%` }}
            />
          )}
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label="Layer"
          aria-valuetext={`Layer ${layer + 1} of ${top + 1}, ${z[layer].toFixed(2)} mm`}
          className="block h-2.5 w-5 rounded-sm border border-primary bg-card shadow-sm outline-none hover:ring-4 hover:ring-ring/40 focus-visible:ring-4 focus-visible:ring-ring/50"
        />
      </SliderPrimitive.Root>
      <p className="text-center leading-tight text-muted-foreground">
        <span className="text-foreground">{layer + 1}</span>
        <br />
        of {top + 1}
      </p>
      {canFollow && (
        <Button variant="outline" size="xs" onClick={() => onPick(null)}>
          Follow
        </Button>
      )}
    </div>
  )
}
