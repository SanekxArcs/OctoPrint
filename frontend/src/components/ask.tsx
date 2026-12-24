import { useState } from "react"
import { create } from "zustand"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

interface ConfirmRequest {
  kind: "confirm"
  title: string
  description: string
  action: string
  cancel?: string
  destructive?: boolean
  resolve: (ok: boolean) => void
}

interface ValueRequest {
  kind: "value"
  title: string
  description?: string
  label: string
  initial: string
  action: string
  /** With options the value is picked from a list, otherwise typed. */
  options?: { value: string; label: string }[]
  resolve: (value: string | null) => void
}

const useAsk = create<{ request: ConfirmRequest | ValueRequest | null }>(() => ({ request: null }))
const close = () => useAsk.setState({ request: null })

export const confirm = (o: Omit<ConfirmRequest, "kind" | "resolve">) =>
  new Promise<boolean>((resolve) =>
    useAsk.setState({ request: { kind: "confirm", ...o, resolve } }),
  )

export const askValue = (o: Omit<ValueRequest, "kind" | "resolve">) =>
  new Promise<string | null>((resolve) =>
    useAsk.setState({ request: { kind: "value", ...o, resolve } }),
  )

export function AskHost() {
  const request = useAsk((s) => s.request)
  if (!request) return null
  return request.kind === "confirm" ? (
    <ConfirmDialog request={request} />
  ) : (
    <ValueDialog request={request} />
  )
}

function ConfirmDialog({ request: r }: { request: ConfirmRequest }) {
  const answer = (ok: boolean) => {
    r.resolve(ok)
    close()
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && answer(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{r.title}</AlertDialogTitle>
          <AlertDialogDescription>{r.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{r.cancel ?? "Cancel"}</AlertDialogCancel>
          <AlertDialogAction
            variant={r.destructive ? "destructive" : "default"}
            onClick={() => answer(true)}
          >
            {r.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function ValueDialog({ request: r }: { request: ValueRequest }) {
  const [value, setValue] = useState(r.initial)
  const answer = (v: string | null) => {
    r.resolve(v)
    close()
  }
  const valid = r.options ? true : value.trim() !== ""
  return (
    <Dialog open onOpenChange={(open) => !open && answer(null)}>
      <DialogContent className="sm:max-w-md" {...(r.description ? {} : { "aria-describedby": undefined })}>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) answer(r.options ? value : value.trim())
          }}
        >
          <DialogHeader>
            <DialogTitle>{r.title}</DialogTitle>
            {r.description && <DialogDescription>{r.description}</DialogDescription>}
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="ask-value">{r.label}</Label>
            {r.options ? (
              <Select value={value} onValueChange={setValue}>
                <SelectTrigger id="ask-value" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {r.options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id="ask-value"
                autoFocus
                autoComplete="off"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onFocus={(e) => {
                  // Select the name but not the extension, like a file manager.
                  const dot = e.target.value.lastIndexOf(".")
                  e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length)
                }}
              />
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => answer(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid}>
              {r.action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
