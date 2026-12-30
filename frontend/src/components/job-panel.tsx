import { LoaderCircle, Pause, Play, RotateCcw, X } from "lucide-react"
import { confirm } from "@/components/ask"
import { Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { run } from "@/lib/action"
import { api } from "@/lib/api"
import { formatDuration, formatFinish } from "@/lib/format"
import { startPrint } from "@/lib/print"
import { isJobActive, printBlocker, RESET_HINT } from "@/lib/status"
import { useStore } from "@/lib/store"
import { useStatus } from "@/lib/use-status"

export function JobPanel() {
  const status = useStatus()
  const job = useStore((s) => s.job)
  const progress = useStore((s) => s.progress)
  const active = isJobActive(status.phase)
  const power = useStore((s) => s.power)
  const needsReset = useStore((s) => s.needsReset)
  const blocker = printBlocker(status, job, power)
  const name = job?.file.display ?? job?.file.name
  const percent = progress?.completion ?? 0
  const left = progress?.printTimeLeft

  const cancel = async () => {
    const ok = await confirm({
      title: "Cancel this print?",
      description: `${name} is ${percent.toFixed(0)}% done. A cancelled print can't be resumed.`,
      action: "Cancel print",
      cancel: "Keep printing",
      destructive: true,
    })
    if (ok) run("Couldn't cancel the print", () => api.job("cancel"))
  }

  const restart = async () => {
    const ok = await confirm({
      title: "Start over from the beginning?",
      description: "Make sure the bed is clear before you start.",
      action: "Start over",
      cancel: "Stay paused",
      destructive: true,
    })
    if (ok) run("Couldn't restart the print", () => api.job("restart"))
  }

  return (
    <Panel title="Print">
      <p className="text-[15px] font-medium break-words" title={job?.file.path ?? undefined}>
        {name ?? "No file loaded"}
      </p>

      {active ? (
        <>
          <div className="mt-2 flex items-baseline justify-between gap-3">
            <span className="text-3xl font-semibold tracking-tight">{percent.toFixed(1)}%</span>
            <span className="text-right text-sm">
              {left != null && status.phase !== "cancelling" && (
                <>
                  {formatDuration(left)} left
                  <span className="block text-muted-foreground">Done at {formatFinish(left)}</span>
                </>
              )}
            </span>
          </div>
          <Progress
            value={percent}
            aria-label="Print progress"
            className="mt-2.5 h-2 bg-muted *:data-[slot=progress-indicator]:bg-go"
          />
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            {status.detail
              ? `${status.label}. ${status.detail}`
              : `${status.label} for ${formatDuration(progress?.printTime ?? 0)}`}
          </p>
        </>
      ) : (
        <p role="status" className="mt-1 text-sm text-muted-foreground">
          {blocker ??
            (job?.estimatedPrintTime
              ? `Ready to print. Takes about ${formatDuration(job.estimatedPrintTime)}.`
              : "Ready to print.")}
        </p>
      )}

      {needsReset && (
        <p role="alert" className="mt-2 text-sm text-warn">
          {RESET_HINT}
        </p>
      )}

      <div className="mt-3 flex gap-2">
        {!active && (
          <Button
            className="flex-1 bg-go text-go-foreground hover:bg-go/90"
            disabled={blocker != null}
            onClick={() =>
              run("Couldn't start the print", () =>
                startPrint(job?.file.path ?? "", () => api.job("start")),
              )
            }
          >
            <Play aria-hidden /> Print
          </Button>
        )}
        {active &&
          (status.phase === "paused" ? (
            <>
              <Button
                className="flex-1 bg-go text-go-foreground hover:bg-go/90"
                onClick={() => run("Couldn't resume the print", () => api.pause("resume"))}
              >
                <Play aria-hidden /> Resume
              </Button>
              <Button variant="outline" onClick={restart}>
                <RotateCcw aria-hidden /> Restart
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              className="flex-1"
              disabled={status.phase !== "printing" && status.phase !== "heating"}
              onClick={() => run("Couldn't pause the print", () => api.pause("pause"))}
            >
              {status.phase === "pausing" ? (
                <LoaderCircle className="animate-spin" aria-hidden />
              ) : (
                <Pause aria-hidden />
              )}
              {status.phase === "pausing" ? "Pausing" : "Pause"}
            </Button>
          ))}
        {active && (
          <Button
            variant="outline"
            disabled={status.phase === "cancelling" || status.phase === "finishing"}
            onClick={cancel}
          >
            {status.phase === "cancelling" ? (
              <LoaderCircle className="animate-spin" aria-hidden />
            ) : (
              <X aria-hidden />
            )}
            {status.phase === "cancelling" ? "Cancelling" : "Cancel"}
          </Button>
        )}
      </div>
    </Panel>
  )
}
