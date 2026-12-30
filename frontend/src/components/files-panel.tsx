import {
  ArrowDownWideNarrow,
  ChevronRight,
  CircleCheck,
  CircleX,
  Copy,
  Download,
  Ellipsis,
  FileBox,
  Folder,
  FolderInput,
  FolderPlus,
  HardDriveDownload,
  Pencil,
  Play,
  Search,
  Trash2,
  Upload,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { askValue, confirm } from "@/components/ask"
import { Hint } from "@/components/hint"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { run } from "@/lib/action"
import { api, downloadUrl, joinPath } from "@/lib/api"
import { allFolders, listFiles, parentPath, type SortKey } from "@/lib/files"
import { formatBytes, formatDate, formatDuration } from "@/lib/format"
import { loadFile, printFile } from "@/lib/print"
import { loadFiles } from "@/lib/socket"
import { canPrint } from "@/lib/status"
import { useStore } from "@/lib/store"
import type { FileEntry } from "@/lib/types"
import { useStatus } from "@/lib/use-status"
import { cn } from "@/lib/utils"

const SORTS: Record<SortKey, string> = { date: "Newest first", name: "Name", size: "Largest first" }
const ACCEPT = ".gcode,.gco,.g"

export function FilesPanel() {
  const files = useStore((s) => s.files)
  const loaded = useStore((s) => s.filesLoaded)
  const usage = useStore((s) => s.usage)
  const jobPath = useStore((s) => (s.job?.file.origin === "local" ? s.job.file.path : null))
  const preview = useStore((s) => s.preview)
  const [folder, setFolder] = useState("")
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<SortKey>("date")
  const input = useRef<HTMLInputElement>(null)
  const { uploads, upload } = useUploads()

  const folders = useMemo(() => allFolders(files), [files])
  // The open folder may be deleted or renamed elsewhere.
  const current = folder === "" || folders.includes(folder) ? folder : ""
  const list = useMemo(() => listFiles(files, current, query, sort), [files, current, query, sort])
  const dragging = useDropZone((dropped) => upload(dropped, current))

  const newFolder = async () => {
    const name = await askValue({
      title: "New folder",
      label: "Folder name",
      initial: "",
      action: "Create folder",
    })
    if (name) {
      await run("Couldn't create the folder", () => api.createFolder(current, name))
      loadFiles()
    }
  }

  return (
    <section aria-label="Files" className="flex min-h-0 flex-1 flex-col">
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/80">
          <div className="rounded-xl border-2 border-dashed border-ring bg-card px-10 py-8 text-center">
            <Upload className="mx-auto mb-2 size-7 text-muted-foreground" aria-hidden />
            <p className="font-medium">Drop G-code to upload</p>
            <p className="text-sm text-muted-foreground">Into {current || "the main folder"}</p>
          </div>
        </div>
      )}

      <div className="grid gap-2.5 px-4 pt-3.5 pb-2.5">
        <div className="flex items-center gap-1">
          <h2 className="mr-auto text-sm font-semibold">Files</h2>
          <Hint text="New folder">
            <Button variant="ghost" size="icon-sm" aria-label="New folder" onClick={newFolder}>
              <FolderPlus />
            </Button>
          </Hint>
          <Button size="sm" onClick={() => input.current?.click()}>
            <Upload aria-hidden /> Upload
          </Button>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              upload([...(e.target.files ?? [])], current)
              e.target.value = ""
            }}
          />
        </div>
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              className="h-8 pl-8 text-sm"
              placeholder="Search all files"
              aria-label="Search all files"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <DropdownMenu>
            <Hint text={`Sort: ${SORTS[sort]}`}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-sm" aria-label={`Sort files: ${SORTS[sort]}`}>
                  <ArrowDownWideNarrow />
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as SortKey)}>
                {Object.entries(SORTS).map(([k, label]) => (
                  <DropdownMenuRadioItem key={k} value={k}>
                    {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {current && !query && <Breadcrumb path={current} onOpen={setFolder} />}
      </div>

      {uploads.map((u) => (
        <div key={u.id} className="grid gap-1.5 border-t px-4 py-2 text-sm">
          <div className="flex justify-between gap-2">
            <span className="truncate">{u.name}</span>
            <span className="text-muted-foreground">{Math.round(u.fraction * 100)}%</span>
          </div>
          <Progress value={u.fraction * 100} className="h-1" aria-label={`Uploading ${u.name}`} />
        </div>
      ))}

      <ul className="min-h-40 flex-1 overflow-y-auto border-t">
        {list.map((f) =>
          f.type === "folder" ? (
            <FolderRow key={f.path} folder={f} onOpen={() => setFolder(f.path)} />
          ) : (
            <FileRow
              key={f.path}
              file={f}
              folders={folders}
              isLoaded={f.path === jobPath}
              isShown={f.path === (preview ?? jobPath)}
              showFolder={query !== ""}
            />
          ),
        )}
        {list.length === 0 && (
          <li className="px-4 py-8 text-center text-sm text-muted-foreground">
            {!loaded
              ? "Loading files…"
              : query
                ? `No files match "${query}".`
                : "Drop a G-code file anywhere on this page to upload it."}
          </li>
        )}
      </ul>

      {usage && (
        <p
          className={cn(
            "border-t px-4 py-2 text-xs text-muted-foreground",
            usage.free / usage.total < 0.05 && "text-destructive",
          )}
        >
          {formatBytes(usage.free)} free of {formatBytes(usage.total)}
        </p>
      )}
    </section>
  )
}

function Breadcrumb({ path, onOpen }: { path: string; onOpen: (path: string) => void }) {
  const parts = path.split("/")
  return (
    <nav aria-label="Folder" className="flex flex-wrap items-center gap-0.5 text-sm">
      <button className="rounded px-1 hover:underline" onClick={() => onOpen("")}>
        All files
      </button>
      {parts.map((p, i) => {
        const target = parts.slice(0, i + 1).join("/")
        return (
          <span key={target} className="flex items-center gap-0.5">
            <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
            <button
              className="rounded px-1 hover:underline aria-[current]:font-medium"
              aria-current={i === parts.length - 1 ? "location" : undefined}
              onClick={() => onOpen(target)}
            >
              {p}
            </button>
          </span>
        )
      })}
    </nav>
  )
}

const rowClass =
  "group relative flex items-center gap-2 border-b border-border/60 pr-2 hover:bg-accent/60 has-[button:focus-visible]:bg-accent/60"
const rowButtonClass =
  "flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-4 text-left outline-none focus-visible:underline"

function FolderRow({ folder, onOpen }: { folder: FileEntry; onOpen: () => void }) {
  const count = folder.children?.length ?? 0
  return (
    <li className={rowClass}>
      <button className={rowButtonClass} onClick={onOpen}>
        <Folder className="size-5 shrink-0 fill-muted-foreground/25 text-muted-foreground" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{folder.display}</span>
          <span className="block text-xs text-muted-foreground">
            {count} {count === 1 ? "item" : "items"}
          </span>
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${folder.display}`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => rename(folder)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => remove(folder)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

function FileRow({
  file,
  folders,
  isLoaded,
  isShown,
  showFolder,
}: {
  file: FileEntry
  folders: string[]
  isLoaded: boolean
  isShown: boolean
  showFolder: boolean
}) {
  const status = useStatus()
  const ready = status.phase === "ready"
  const printable = useStore((s) => canPrint(status, s.power))
  const last = file.prints?.last
  const time = file.gcodeAnalysis?.estimatedPrintTime
  const facts = [
    showFolder && parentPath(file.path),
    time ? formatDuration(time) : null,
    formatBytes(file.size),
    file.date ? formatDate(file.date) : null,
  ].filter(Boolean)

  return (
    <li className={cn(rowClass, isShown && "bg-accent hover:bg-accent")}>
      <button
        className={rowButtonClass}
        aria-pressed={isShown}
        title={`Show ${file.display} in 3D`}
        onClick={() => useStore.setState({ preview: isLoaded ? null : file.path })}
        onDoubleClick={() => ready && !isLoaded && loadFile(file)}
      >
        {file.refs?.thumbnail ? (
          <img src={file.refs.thumbnail} alt="" className="size-8 shrink-0 object-contain" />
        ) : (
          <FileBox className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium">{file.display}</span>
            {last &&
              (last.success ? (
                <CircleCheck className="size-3.5 shrink-0 text-go" aria-label="Last print succeeded" />
              ) : (
                <CircleX
                  className="size-3.5 shrink-0 text-destructive"
                  aria-label="Last print failed or was cancelled"
                />
              ))}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {isLoaded && <span className="font-medium text-foreground">Loaded, </span>}
            {facts.join(", ")}
          </span>
        </span>
      </button>
      <Hint text="Print">
        <Button
          variant="ghost"
          size="icon-xs"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:hidden pointer-coarse:opacity-100"
          aria-label={`Print ${file.display}`}
          disabled={!printable}
          onClick={() => printFile(file)}
        >
          <Play />
        </Button>
      </Hint>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${file.display}`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem disabled={!printable} onSelect={() => printFile(file)}>
            <Play /> Print
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!ready || isLoaded} onSelect={() => loadFile(file)}>
            <HardDriveDownload /> Load
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <a href={downloadUrl(file.path)} download>
              <Download /> Download
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => rename(file)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => duplicate(file)}>
            <Copy /> Duplicate
          </DropdownMenuItem>
          {folders.length > 0 && (
            <DropdownMenuItem onSelect={() => moveTo(file, folders)}>
              <FolderInput /> Move to…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => remove(file)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

// ---------- actions ----------

/** The open preview would point at a path that no longer exists. */
function forgetPreview(path: string) {
  const { preview } = useStore.getState()
  if (preview === path || preview?.startsWith(path + "/")) useStore.setState({ preview: null })
}

async function rename(f: FileEntry) {
  const name = await askValue({
    title: `Rename ${f.display}`,
    label: "New name",
    initial: f.display,
    action: "Rename",
  })
  if (!name || name === f.display) return
  if (await run("Couldn't rename", () => api.move(f.path, joinPath(parentPath(f.path), name))))
    forgetPreview(f.path)
  loadFiles()
}

async function duplicate(f: FileEntry) {
  const dot = f.display.lastIndexOf(".")
  const name = await askValue({
    title: `Duplicate ${f.display}`,
    label: "Name of the copy",
    initial: dot > 0 ? `${f.display.slice(0, dot)}-copy${f.display.slice(dot)}` : `${f.display}-copy`,
    action: "Duplicate",
  })
  if (!name) return
  await run("Couldn't duplicate", () => api.copy(f.path, joinPath(parentPath(f.path), name)))
  loadFiles()
}

async function moveTo(f: FileEntry, folders: string[]) {
  const here = parentPath(f.path)
  const options = ["", ...folders]
    .filter((p) => p !== here)
    .map((p) => ({ value: `/${p}`, label: p || "Main folder" }))
  const target = await askValue({
    title: `Move ${f.display}`,
    label: "Folder",
    initial: options[0].value,
    options,
    action: "Move",
  })
  if (target === null) return
  if (await run("Couldn't move", () => api.move(f.path, joinPath(target.slice(1), f.name))))
    forgetPreview(f.path)
  loadFiles()
}

async function remove(f: FileEntry) {
  const ok = await confirm({
    title: `Delete ${f.display}?`,
    description:
      f.type === "folder"
        ? "The folder and everything in it is deleted for good."
        : "The file is deleted for good.",
    action: "Delete",
    destructive: true,
  })
  if (!ok) return
  if (await run("Couldn't delete", () => api.remove(f.path))) forgetPreview(f.path)
  loadFiles()
}

// ---------- upload ----------

interface UploadItem {
  id: number
  name: string
  fraction: number
}
let nextUpload = 0

function useUploads() {
  const [uploads, setUploads] = useState<UploadItem[]>([])

  const upload = async (files: File[], folder: string) => {
    for (const file of files) {
      if (!/\.(gcode|gco|g)$/i.test(file.name)) {
        toast.error(`${file.name} isn't a G-code file`, {
          description: "Slice the model first, then upload the .gcode file.",
        })
        continue
      }
      let exists = false
      if (!(await run("Couldn't upload", async () => (exists = await api.exists(folder, file.name)))))
        return
      if (
        exists &&
        !(await confirm({
          title: `Replace ${file.name}?`,
          description: "A file with this name already exists here.",
          action: "Replace",
          destructive: true,
        }))
      )
        continue

      const id = nextUpload++
      setUploads((u) => [...u, { id, name: file.name, fraction: 0 }])
      const ok = await run(`Couldn't upload ${file.name}`, () =>
        api.uploadFile(file, folder, (fraction) =>
          setUploads((u) => u.map((x) => (x.id === id ? { ...x, fraction } : x))),
        ),
      )
      setUploads((u) => u.filter((x) => x.id !== id))
      if (ok) toast.success(`Uploaded ${file.name}`)
    }
    loadFiles()
  }

  return { uploads, upload }
}

/** Accepts files dropped anywhere on the page. */
function useDropZone(onDrop: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false)
  const handler = useRef(onDrop)
  useEffect(() => {
    handler.current = onDrop
  })
  useEffect(() => {
    const abort = new AbortController()
    const { signal } = abort
    let depth = 0
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth++
      setDragging(true)
    }
    const leave = (e: DragEvent) => {
      if (hasFiles(e) && --depth <= 0) {
        depth = 0
        setDragging(false)
      }
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      handler.current([...(e.dataTransfer?.files ?? [])])
    }
    addEventListener("dragenter", enter, { signal })
    addEventListener("dragleave", leave, { signal })
    addEventListener("dragover", (e) => hasFiles(e) && e.preventDefault(), { signal })
    addEventListener("drop", drop, { signal })
    return () => abort.abort()
  }, [])
  return dragging
}
