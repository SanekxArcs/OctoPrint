import { lazy, Suspense, useEffect } from "react"
import { Toaster } from "sonner"
import { AskHost } from "@/components/ask"
import { FilesPanel } from "@/components/files-panel"
import { JobPanel } from "@/components/job-panel"
import { MotionPanel } from "@/components/motion-panel"
import { TemperatureChart } from "@/components/temperature-chart"
import { TemperaturePanel } from "@/components/temperature-panel"
import { Terminal } from "@/components/terminal"
import { TopBar } from "@/components/top-bar"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TooltipProvider } from "@/components/ui/tooltip"
import { startSocket } from "@/lib/socket"
import { isJobActive } from "@/lib/status"
import { useStore } from "@/lib/store"
import { useIsDark } from "@/lib/theme"
import { useStatus } from "@/lib/use-status"

// three.js is most of the bundle; the rest of the page does not wait for it.
const ViewerPanel = lazy(() =>
  import("@/components/viewer-panel").then((m) => ({ default: m.ViewerPanel })),
)

export function App() {
  const dark = useIsDark()
  useEffect(startSocket, [])
  return (
    <TooltipProvider delayDuration={400}>
      <PageTitle />
      <div className="flex min-h-dvh flex-col lg:h-dvh">
        <TopBar />
        {/* One screen on desktop. On small screens: job, 3D, controls, chart, files. */}
        <main className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[17rem_minmax(0,1fr)_19rem] xl:grid-cols-[20rem_minmax(0,1fr)_21rem]">
          <div className="flex min-h-0 flex-col bg-card max-lg:order-5 max-lg:border-t lg:border-r">
            <FilesPanel />
          </div>
          <div className="flex min-h-0 min-w-0 flex-col max-lg:contents">
            <div className="flex min-h-0 flex-1 max-lg:order-2 max-lg:h-[60dvh] max-lg:flex-none max-lg:border-y">
              <Suspense fallback={<div className="flex-1 bg-viewer" />}>
                <ViewerPanel />
              </Suspense>
            </div>
            <div className="h-64 shrink-0 border-t bg-card max-lg:order-4 max-lg:h-72">
              <Tabs defaultValue="chart" className="h-full gap-1">
                <TabsList variant="line" className="px-3 pt-1.5">
                  <TabsTrigger value="chart">Temperature</TabsTrigger>
                  <TabsTrigger value="terminal">Terminal</TabsTrigger>
                </TabsList>
                <TabsContent value="chart" className="min-h-0">
                  <TemperatureChart />
                </TabsContent>
                <TabsContent value="terminal" className="min-h-0">
                  <Terminal />
                </TabsContent>
              </Tabs>
            </div>
          </div>
          <div className="min-h-0 divide-y bg-card max-lg:contents lg:overflow-y-auto lg:border-l">
            <div className="bg-card max-lg:order-1">
              <JobPanel />
            </div>
            <div className="divide-y bg-card max-lg:order-3">
              <TemperaturePanel />
              <MotionPanel />
            </div>
          </div>
        </main>
      </div>
      <AskHost />
      <Toaster theme={dark ? "dark" : "light"} richColors closeButton position="bottom-center" />
    </TooltipProvider>
  )
}

/** Progress in the tab title, so it is visible while working in another tab. */
function PageTitle() {
  const { phase, label } = useStatus()
  const percent = useStore((s) => Math.floor(s.progress?.completion ?? 0))
  const name = useStore((s) => s.profile?.name ?? "OctoPrint")
  return <title>{isJobActive(phase) ? `${percent}% ${label} | ${name}` : `${label} | ${name}`}</title>
}
