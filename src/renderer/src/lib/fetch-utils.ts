const sleep = (ms: number) => new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms))

export async function fetchOkWithRetry(
  url: string,
  {
    attempts = 20,
    delayMs = 100,
    timeoutMs = 1000,
  }: { attempts?: number; delayMs?: number; timeoutMs?: number } = {}
): Promise<Response> {
  let lastError: unknown

  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController()
    const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetch(url, { signal: controller.signal })
      if (response.ok) return response
      lastError = new Error(`HTTP ${response.status} ${response.statusText}`)
    } catch (error) {
      lastError = error
    } finally {
      clearTimeout(timeoutId)
    }

    await sleep(delayMs)
  }

  const errorMessage = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(`Failed to fetch ${url} after ${attempts} attempts: ${errorMessage}`)
}
