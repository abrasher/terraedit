type FetcherConfig<TData> = {
  url: string
  method?: string
  params?: Record<string, unknown>
  data?: TData
  headers?: HeadersInit
  signal?: AbortSignal
}

export async function fetcher<TResponse, TData = unknown>(
  config: FetcherConfig<TData>
): Promise<TResponse> {
  const baseUrl = await window.api.getBackendUrl()
  if (!baseUrl) throw new Error('Backend not available')

  const requestUrl = new URL(`${baseUrl}${config.url}`)
  if (config.params) {
    Object.entries(config.params).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach((entry) => requestUrl.searchParams.append(key, String(entry)))
        return
      }

      if (value !== undefined && value !== null) {
        requestUrl.searchParams.append(key, String(value))
      }
    })
  }

  const body =
    config.data === undefined
      ? undefined
      : config.data instanceof FormData
        ? config.data
        : JSON.stringify(config.data)

  const response = await fetch(requestUrl.toString(), {
    method: config.method ?? 'GET',
    headers: config.headers,
    body,
    signal: config.signal,
  })

  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || response.statusText)
  }

  if (response.status === 204) return undefined as TResponse
  return (await response.json()) as TResponse
}
