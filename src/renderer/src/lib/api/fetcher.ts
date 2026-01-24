/**
 * Custom HTTP error with status code and response body.
 */
export class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: unknown
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export async function fetcher<TResponse>(url: string, options?: RequestInit): Promise<TResponse> {
  const baseUrl = await window.api.getBackendUrl()
  if (!baseUrl) throw new Error('Backend not available')

  // Auto-add JSON content-type for requests with JSON bodies
  const headers = new Headers(options?.headers)
  if (options?.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${baseUrl}${url}`, {
    ...options,
    headers,
  })

  if (!response.ok) {
    const contentType = response.headers.get('content-type')
    let body: unknown
    let message: string

    if (contentType?.includes('application/json')) {
      try {
        body = (await response.json()) as unknown
        message =
          typeof body === 'object' && body !== null && 'message' in body
            ? String(body.message)
            : response.statusText
      } catch {
        message = response.statusText
      }
    } else {
      body = await response.text()
      message = typeof body === 'string' && body ? body : response.statusText
    }

    throw new HttpError(message, response.status, body)
  }

  if (response.status === 204) {
    return { data: undefined, status: response.status } as TResponse
  }

  const data = (await response.json()) as unknown
  return { data, status: response.status } as TResponse
}
