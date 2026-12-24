import { findFile } from "./store"
import type { FileEntry } from "./types"

export type SortKey = "date" | "name" | "size"

export const parentPath = (path: string) => path.split("/").slice(0, -1).join("/")

export function allFolders(files: FileEntry[]): string[] {
  return files
    .flatMap((f) => (f.type === "folder" ? [f.path, ...allFolders(f.children ?? [])] : []))
    .sort()
}

const flatten = (files: FileEntry[]): FileEntry[] =>
  files.flatMap((f) => (f.type === "folder" ? flatten(f.children ?? []) : [f]))

const byName = (a: FileEntry, b: FileEntry) =>
  a.display.localeCompare(b.display, undefined, { numeric: true })

const compare: Record<SortKey, (a: FileEntry, b: FileEntry) => number> = {
  name: byName,
  date: (a, b) => (b.date ?? 0) - (a.date ?? 0) || byName(a, b),
  size: (a, b) => (b.size ?? 0) - (a.size ?? 0) || byName(a, b),
}

/** Contents of one folder, folders first. A search looks through all folders instead. */
export function listFiles(
  files: FileEntry[],
  folder: string,
  query: string,
  sort: SortKey,
): FileEntry[] {
  const q = query.trim().toLowerCase()
  if (q) {
    return flatten(files)
      .filter((f) => f.display.toLowerCase().includes(q))
      .sort(compare[sort])
  }
  const list = folder ? (findFile(files, folder)?.children ?? []) : files
  return [
    ...list.filter((f) => f.type === "folder").sort(byName),
    ...list.filter((f) => f.type !== "folder").sort(compare[sort]),
  ]
}
