export async function fetcher<TResponse>(url: string, options?: RequestInit): Promise<TResponse> {
  const baseUrl = await window.api.getBackendUrl()
  if (!baseUrl) throw new Error('Backend not available')

  const response = await fetch(`${baseUrl}${url}`, options)

  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || response.statusText)
  }

  if (response.status === 204) {
    return { data: undefined, status: response.status } as TResponse
  }

  const data = (await response.json()) as unknown
  return { data, status: response.status } as TResponse
}
