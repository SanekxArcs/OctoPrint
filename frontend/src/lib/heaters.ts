/** Colour follows the heater everywhere: panel, chart and legend. */
export const heaterColor = (key: string) => {
  if (key === "bed") return "var(--bed)"
  if (key === "chamber") return "var(--chamber)"
  // Extra nozzles share the hue; the chart and rows also name them.
  const n = Number(key.replace("tool", ""))
  return n ? `color-mix(in oklab, var(--nozzle), var(--foreground) ${n * 25}%)` : "var(--nozzle)"
}
