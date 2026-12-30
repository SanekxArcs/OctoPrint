import type { ConnectionInfo, FileEntry, PowerState, PrinterProfile, TempPreset } from "./types"

declare global {
  interface Window {
    __OCTOPRINT_BASE__?: string
  }
}

/** Path prefix when OctoPrint runs behind a reverse proxy, otherwise "". */
export const BASE = window.__OCTOPRINT_BASE__ ?? ""

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** OctoPrint suffixes its cookies with the port and path prefix it is served from. */
function csrfToken(): string | null {
  const port = location.port || (location.protocol === "https:" ? "443" : "80")
  const suffix = `_P${port}` + (BASE ? `_R${BASE.replaceAll("/", "|")}` : "")
  const cookies = new Map(
    document.cookie.split("; ").map((c) => {
      const i = c.indexOf("=")
      return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))] as const
    }),
  )
  return cookies.get(`csrf_token${suffix}`) ?? cookies.get("csrf_token") ?? null
}

function headers(json: boolean): Record<string, string> {
  const h: Record<string, string> = { "X-OctoPrint-Api-Version": "2.0.0" }
  const token = csrfToken()
  if (token) h["X-CSRF-Token"] = token
  if (json) h["Content-Type"] = "application/json"
  return h
}

function errorText(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: string }
    if (parsed.error) return parsed.error
  } catch {
    // not JSON
  }
  if (status === 403) return "Your account isn't allowed to do this."
  return `OctoPrint answered with an error (HTTP ${status}).`
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: headers(body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    })
  } catch {
    throw new ApiError(0, "Can't reach the OctoPrint server.")
  }
  const text = await res.text()
  if (!res.ok) throw new ApiError(res.status, errorText(res.status, text))
  return (text ? JSON.parse(text) : undefined) as T
}

const get = <T>(path: string) => request<T>("GET", path)
const post = <T = void>(path: string, body: unknown) => request<T>("POST", path, body)

export const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/")

export const downloadUrl = (path: string) => `${BASE}/downloads/files/local/${encodePath(path)}`

export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)

export const api = {
  passiveLogin: () =>
    post<{ name?: string; session?: string } | undefined>("/login", { passive: true }),
  logout: () => post("/logout", {}),

  presets: () =>
    get<{ temperature?: { profiles?: TempPreset[] } }>("/settings").then(
      (s) => s.temperature?.profiles ?? [],
    ),
  profiles: () =>
    get<{ profiles: Record<string, PrinterProfile> }>("/printerprofiles").then((r) =>
      Object.values(r.profiles),
    ),

  connection: () => get<ConnectionInfo>("/connection"),
  connect: (body: {
    connector: string
    parameters: Record<string, unknown>
    printerProfile: string
    save?: boolean
  }) => post("/connection", { command: "connect", ...body }),
  disconnect: () => post("/connection", { command: "disconnect" }),

  job: (command: "start" | "restart" | "cancel") => post("/job", { command }),
  pause: (action: "pause" | "resume") => post("/job", { command: "pause", action }),

  setTarget: (heater: string, value: number) =>
    heater === "bed" || heater === "chamber"
      ? post(`/printer/${heater}`, { command: "target", target: value })
      : post("/printer/tool", { command: "target", targets: { [heater]: value } }),
  jog: (axes: Partial<Record<"x" | "y" | "z", number>>) =>
    post("/printer/printhead", { command: "jog", ...axes }),
  home: (axes: ("x" | "y" | "z")[]) => post("/printer/printhead", { command: "home", axes }),
  extrude: (amount: number) => post("/printer/tool", { command: "extrude", amount }),
  feedrate: (factor: number) => post("/printer/printhead", { command: "feedrate", factor }),
  flowrate: (factor: number) => post("/printer/tool", { command: "flowrate", factor }),
  gcode: (...commands: string[]) => post("/printer/command", { commands }),

  powerState: () => get<PowerState>("/plugin/powersocket"),
  power: (command: "on" | "off" | "print" | "keep_on" | "auto_off", args: Record<string, unknown> = {}) =>
    post<PowerState>("/plugin/powersocket", { command, ...args }),

  files: () =>
    get<{ files: FileEntry[]; usage?: { free: number; total: number } | null }>(
      "/files/local?recursive=true",
    ),
  select: (path: string, print: boolean) =>
    post(`/files/local/${encodePath(path)}`, { command: "select", print }),
  remove: (path: string) => request<void>("DELETE", `/files/local/${encodePath(path)}`),
  move: (path: string, destination: string) =>
    post(`/files/local/${encodePath(path)}`, { command: "move", destination }),
  copy: (path: string, destination: string) =>
    post(`/files/local/${encodePath(path)}`, { command: "copy", destination }),
  exists: (folder: string, filename: string) =>
    post<{ exists: boolean }>("/files/test", {
      command: "exists",
      storage: "local",
      path: folder,
      filename,
    }).then((r) => r.exists),
  createFolder: (parent: string, name: string) => {
    const form = new FormData()
    form.append("foldername", name)
    if (parent) form.append("path", parent)
    return upload(form)
  },
  uploadFile: (file: File, folder: string, onProgress: (fraction: number) => void) => {
    const form = new FormData()
    form.append("file", file)
    if (folder) form.append("path", folder)
    return upload(form, onProgress)
  },
}

/** XMLHttpRequest because fetch can't report upload progress. */
function upload(form: FormData, onProgress?: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", `${BASE}/api/files/local`)
    for (const [k, v] of Object.entries(headers(false))) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total)
    }
    xhr.onload = () =>
      xhr.status < 300
        ? resolve()
        : reject(new ApiError(xhr.status, errorText(xhr.status, xhr.responseText)))
    xhr.onerror = () => reject(new ApiError(0, "The upload was interrupted."))
    xhr.send(form)
  })
}
