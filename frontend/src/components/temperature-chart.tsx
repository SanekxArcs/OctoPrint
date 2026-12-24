import { useEffect, useRef, useState } from "react"
import uPlot from "uplot"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { formatClock } from "@/lib/format"
import { heaterColor } from "@/lib/heaters"
import { heaterName } from "@/lib/status"
import { useStore } from "@/lib/store"
import { useIsDark } from "@/lib/theme"
import type { TempSample } from "@/lib/types"

const RANGES = ["5", "15", "30"]

function toData(temps: TempSample[], keys: string[]): uPlot.AlignedData {
  return [
    temps.map((t) => t.time),
    ...keys.flatMap((k) => [
      temps.map((t) => t.heaters[k]?.actual ?? null),
      // A target of 0 means "off", not a line along the bottom.
      temps.map((t) => t.heaters[k]?.target || null),
    ]),
  ] as uPlot.AlignedData
}

/** uPlot draws on a canvas, so CSS variables have to be resolved to real colours first. */
function resolveColor(css: string, el: HTMLElement): string {
  const probe = document.createElement("span")
  probe.style.color = css
  el.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

export function TemperatureChart() {
  const keys = useStore((s) => Object.keys(s.temps.at(-1)?.heaters ?? {}).join(","))
  const latest = useStore((s) => s.temps.at(-1))
  const dark = useIsDark()
  const [minutes, setMinutes] = useState("15")
  const [hovered, setHovered] = useState<TempSample | null>(null)
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = host.current
    if (!el || !keys) return
    const heaters = keys.split(",")
    const color = (c: string) => resolveColor(c, el)
    const text = color("var(--muted-foreground)")
    const grid = color("var(--border)")
    const font = `12px ${getComputedStyle(el).fontFamily}`
    const span = Number(minutes) * 60

    const chart = new uPlot(
      {
        width: el.clientWidth || 300,
        height: el.clientHeight || 150,
        padding: [10, 32, 0, 0],
        legend: { show: false },
        cursor: { y: false, drag: { x: false, y: false }, points: { size: 8 } },
        scales: {
          x: { range: (_u, _min, max) => [max - span, max] },
          y: { range: (_u, _min, max) => [0, Math.max(50, Math.ceil(((max ?? 0) + 10) / 50) * 50)] },
        },
        axes: [
          {
            stroke: text,
            font,
            size: 28,
            space: 70,
            grid: { show: false },
            ticks: { show: false },
            values: (_u, splits) => splits.map(formatClock),
            incrs: [60, 120, 300, 600],
          },
          {
            stroke: text,
            font,
            size: 44,
            space: 32,
            grid: { stroke: grid, width: 1 },
            ticks: { show: false },
            values: (_u, splits) => splits.map((v) => `${v}°`),
          },
        ],
        series: [
          {},
          ...heaters.flatMap((k): uPlot.Series[] => [
            { stroke: color(heaterColor(k)), width: 2, points: { show: false } },
            {
              stroke: color(`color-mix(in oklab, ${heaterColor(k)} 65%, transparent)`),
              width: 1.5,
              dash: [5, 5],
              points: { show: false },
            },
          ]),
        ],
        hooks: {
          setCursor: [
            (u) => setHovered(u.cursor.idx == null ? null : (useStore.getState().temps[u.cursor.idx] ?? null)),
          ],
        },
      },
      toData(useStore.getState().temps, heaters),
      el,
    )
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.temps !== prev.temps) chart.setData(toData(s.temps, heaters))
    })
    const observer = new ResizeObserver(() =>
      chart.setSize({ width: el.clientWidth, height: el.clientHeight }),
    )
    observer.observe(el)
    return () => {
      unsubscribe()
      observer.disconnect()
      chart.destroy()
      setHovered(null)
    }
  }, [keys, dark, minutes])

  const shown = hovered ?? latest

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 pt-1 text-sm">
        {shown &&
          Object.entries(shown.heaters).map(([k, r]) => (
            <span key={k} className="flex items-center gap-1.5">
              <span
                className="h-0.5 w-3.5 rounded-full"
                style={{ background: heaterColor(k) }}
                aria-hidden
              />
              <span className="text-muted-foreground">{heaterName(k)}</span>
              <span className="font-medium">{r.actual?.toFixed(1)}°</span>
              {!!r.target && (
                <span className="text-muted-foreground">target {r.target.toFixed(0)}°</span>
              )}
            </span>
          ))}
        {hovered && <span className="text-muted-foreground">at {formatClock(hovered.time)}</span>}
        <ToggleGroup
          type="single"
          size="sm"
          className="ml-auto"
          value={minutes}
          onValueChange={(v) => v && setMinutes(v)}
          aria-label="Time range"
        >
          {RANGES.map((r) => (
            <ToggleGroupItem key={r} value={r} className="h-7 px-2 text-xs">
              {r} min
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={host}
          role="img"
          aria-label="Temperature over time"
          className="absolute inset-0 overflow-hidden"
        />
        {!keys && (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            Temperatures appear here once the printer is connected.
          </p>
        )}
      </div>
    </div>
  )
}
