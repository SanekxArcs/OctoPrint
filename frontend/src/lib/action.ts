import { toast } from "sonner"

/** Runs an API call and reports a failure as a toast. Resolves to whether it worked. */
export async function run(failure: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn()
    return true
  } catch (e) {
    toast.error(failure, { description: (e as Error).message })
    return false
  }
}
