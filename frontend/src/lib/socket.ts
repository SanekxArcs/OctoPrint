import { toast } from "sonner"
import { api, ApiError, BASE } from "./api"
import { RESET_HINT } from "./status"
import { MAX_LOG_LINES, setNeedsReset, TEMP_HISTORY_S, toLogLines, useStore } from "./store"
import type { Job, PowerState, PrinterState, Progress, Reading, TempSample } from "./types"

type RawSample = { time: number } & Record<string, Reading | number>

interface StatePayload {
  state?: PrinterState
  job?: Job
  progress?: Progress
  temps?: RawSample[]
  logs?: string[]
}

interface Message {
  current?: StatePayload
  history?: StatePayload
  event?: { type: string; payload: Record<string, unknown> | null }
  plugin?: { plugin: string; data: unknown }
  reauthRequired?: { reason: string }
}

const HEATER = /^(tool\d+|bed|chamber)$/

export function parseSample(raw: RawSample): TempSample {
  const heaters: Record<string, Reading> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (HEATER.test(key) && typeof value === "object" && value.actual != null) {
      heaters[key] = value
    }
  }
  return { time: raw.time, heaters }
}

export async function loadFiles() {
  try {
    const { files, usage } = await api.files()
    useStore.setState({ files, usage: usage ?? null, filesLoaded: true })
  } catch (e) {
    toast.error("Couldn't load the file list", { description: (e as Error).message })
  }
}

async function loadConfig() {
  const [presets, profiles] = await Promise.all([
    api.presets(),
    // Restricted accounts may not read profiles; the bed then keeps its default size.
    api.profiles().catch(() => []),
  ])
  useStore.setState({
    presets,
    profile: profiles.find((p) => p.current) ?? profiles.find((p) => p.default) ?? null,
  })
}

/** Several file events arrive in a burst; refresh once. */
let filesTimer: ReturnType<typeof setTimeout> | undefined
function scheduleFiles() {
  clearTimeout(filesTimer)
  filesTimer = setTimeout(loadFiles, 250)
}

export function applyState(p: StatePayload, replace: boolean) {
  // Only the full state sent on (re)connect: a live update can still be older than the stop.
  if (replace && p.state?.flags.operational) setNeedsReset(false)
  useStore.setState((s) => {
    const next: Partial<typeof s> = {}
    if (p.state) next.printer = p.state
    if (p.job) next.job = p.job
    if (p.progress) next.progress = p.progress
    if (p.temps && (replace || p.temps.length)) {
      const temps = [...(replace ? [] : s.temps), ...p.temps.map(parseSample)]
      const oldest = (temps.at(-1)?.time ?? 0) - TEMP_HISTORY_S
      next.temps = temps.filter((t) => t.time >= oldest)
    }
    if (p.logs && (replace || p.logs.length)) {
      next.logs = [...(replace ? [] : s.logs), ...toLogLines(p.logs)].slice(-MAX_LOG_LINES)
    }
    return next
  })
}

export function onEvent(type: string, payload: Record<string, unknown>) {
  const name = String(payload.name ?? "")
  switch (type) {
    case "UpdatedFiles":
    case "MetadataAnalysisFinished":
    case "MetadataStatisticsUpdated":
      scheduleFiles()
      break
    case "PrintDone":
      scheduleFiles()
      toast.success("Print finished", { description: name, duration: Infinity })
      break
    case "PrintFailed":
      scheduleFiles()
      // Cancelled prints also fire PrintFailed; the user already knows about those.
      if (payload.reason !== "cancelled") {
        toast.error("Print failed", { description: name, duration: Infinity })
      }
      break
    case "Error":
      toast.error("Printer error", { description: String(payload.error ?? ""), duration: Infinity })
      break
    case "EStop":
      setNeedsReset(true)
      break
    case "Connected":
      setNeedsReset(false)
      loadConfig().catch(() => {})
      break
    case "SettingsUpdated":
    case "PrinterProfileModified":
      loadConfig().catch(() => {})
      break
  }
}

/** Keeps one socket to OctoPrint alive. Returns a function that shuts it down. */
export function startSocket(): () => void {
  let ws: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let attempts = 0
  let stopped = false

  const reconnect = () => {
    if (stopped) return
    useStore.setState({ link: "offline" })
    const delay = Math.min(1000 * 2 ** attempts++, 15000)
    clearTimeout(retry)
    retry = setTimeout(open, delay)
  }

  const open = async () => {
    // The session key authenticates the socket. It changes when the server restarts.
    let auth: { name?: string; session?: string } | undefined
    try {
      auth = await api.passiveLogin()
    } catch (e) {
      if (e instanceof ApiError && [400, 401, 403].includes(e.status)) {
        // Session expired, or the CSRF cookie is gone (400). Loading the page again
        // sets a new cookie or leads to OctoPrint's login form.
        location.reload()
        return
      }
      reconnect()
      return
    }
    if (stopped) return

    const scheme = location.protocol === "https:" ? "wss" : "ws"
    const socket = new WebSocket(`${scheme}://${location.host}${BASE}/sockjs/websocket`)
    ws = socket
    socket.onopen = () => {
      attempts = 0
      if (auth?.name && auth.session) {
        socket.send(JSON.stringify({ auth: `${auth.name}:${auth.session}` }))
      }
      useStore.setState({ link: "online", user: auth?.name ?? null })
      loadConfig().catch((e: Error) => {
        // The page itself requires this permission, so a 403 means the session is gone
        // and we are now anonymous. Loading the page again leads to the login form.
        if (e instanceof ApiError && e.status === 403) location.reload()
        else toast.error("Couldn't load printer settings", { description: e.message })
      })
      loadFiles()
      // Fails when the plugin isn't installed; the button then stays hidden.
      api.powerState().then(
        (power) => useStore.setState({ power }),
        () => useStore.setState({ power: null }),
      )
    }
    socket.onmessage = (ev) => {
      const msg = JSON.parse(ev.data as string) as Message
      if (msg.history) applyState(msg.history, true)
      else if (msg.current) applyState(msg.current, false)
      else if (msg.event) onEvent(msg.event.type, msg.event.payload ?? {})
      else if (msg.plugin?.plugin === "powersocket") {
        const power = msg.plugin.data as PowerState
        if (power.startError && useStore.getState().power?.starting) {
          toast.error("Couldn't start the print", {
            description: useStore.getState().needsReset
              ? `${power.startError} ${RESET_HINT}`
              : power.startError,
            duration: Infinity,
          })
        }
        useStore.setState({ power })
      } else if (msg.reauthRequired) location.reload()
    }
    socket.onclose = () => {
      if (ws === socket) reconnect()
    }
  }

  open()
  return () => {
    stopped = true
    clearTimeout(retry)
    const s = ws
    ws = null
    s?.close()
  }
}
