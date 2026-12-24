export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "–"
  if (seconds < 60) return "< 1 min"
  const minutes = Math.round(seconds / 60)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? `${h} h ${m} min` : `${m} min`
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "–"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let i = 0
  let n = bytes
  while (n >= 1000 && i < units.length - 1) {
    n /= 1000
    i++
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" })
const dayClock = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
})

export function formatFinish(secondsLeft: number, now = Date.now()): string {
  const end = new Date(now + secondsLeft * 1000)
  return (end.toDateString() === new Date(now).toDateString() ? clock : dayClock).format(end)
}

export const formatClock = (unixSeconds: number) => clock.format(new Date(unixSeconds * 1000))

const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" })
export const formatDate = (unixSeconds: number) => day.format(new Date(unixSeconds * 1000))
