import {
  CircleAlert,
  EllipsisVertical,
  ExternalLink,
  LogOut,
  Monitor,
  Moon,
  OctagonX,
  Printer,
  Sun,
} from "lucide-react"
import { confirm } from "@/components/ask"
import { ConnectionMenu } from "@/components/connection-menu"
import { Hint } from "@/components/hint"
import { PowerButton } from "@/components/power-button"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { run } from "@/lib/action"
import { api, BASE } from "@/lib/api"
import { useStore } from "@/lib/store"
import { setTheme, useIsDark, useTheme, type Theme } from "@/lib/theme"

export function TopBar() {
  const link = useStore((s) => s.link)
  const profile = useStore((s) => s.profile)
  const user = useStore((s) => s.user)
  const operational = useStore((s) => s.printer?.flags.operational ?? false)
  const dark = useIsDark()
  const theme = useTheme()
  const power = useStore((s) => s.power)

  const stop = async () => {
    const ok = await confirm({
      title: "Stop the printer immediately?",
      description:
        "Halts motors and heaters, and any print is lost. The printer has to be reset afterwards. If it doesn't react, use its power switch.",
      action: "Stop now",
      destructive: true,
    })
    if (ok) run("Couldn't send the emergency stop", () => api.gcode("M112"))
  }

  return (
    <header className="flex h-13 shrink-0 items-center gap-2 border-b bg-card px-3 sm:px-4">
      <Printer className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <h1 className="mr-1 truncate text-[15px] font-semibold">{profile?.name ?? "OctoPrint"}</h1>
      <ConnectionMenu />

      <div role="status" className="min-w-0">
        {link === "offline" && (
          <span className="flex items-center gap-1.5 text-sm text-destructive">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            <span className="truncate">OctoPrint server not responding. Reconnecting…</span>
          </span>
        )}
      </div>

      <div className="ml-auto flex items-center gap-1">
        <PowerButton />
        <Button
          variant="outline"
          size="sm"
          className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive dark:border-destructive/50"
          disabled={!operational}
          onClick={stop}
        >
          <OctagonX aria-hidden />
          <span className="max-sm:sr-only">Emergency stop</span>
        </Button>
        <Hint text={dark ? "Switch to light theme" : "Switch to dark theme"}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => setTheme(dark ? "light" : "dark")}
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
        </Hint>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Menu">
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as Theme)}>
              <DropdownMenuRadioItem value="system">
                <Monitor /> Same as system
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">
                <Sun /> Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <Moon /> Dark
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            {power?.configured && (
              <>
                <DropdownMenuCheckboxItem
                  checked={power.autoOff}
                  onCheckedChange={(enabled) =>
                    run("Couldn't change the setting", () => api.power("auto_off", { enabled }))
                  }
                >
                  Switch off after a print
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem asChild>
              <a href={`${BASE}/?ui=classic`}>
                <ExternalLink />
                <span>
                  Classic interface
                  <span className="block text-xs text-muted-foreground">
                    Settings, plugins, timelapse
                  </span>
                </span>
              </a>
            </DropdownMenuItem>
            {user && (
              <DropdownMenuItem
                onSelect={async () => {
                  if (await run("Couldn't log out", api.logout)) location.reload()
                }}
              >
                <LogOut /> Log out {user}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
