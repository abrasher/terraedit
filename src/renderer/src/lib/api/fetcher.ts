export async function fetcher<T>(url: string, options: RequestInit = {}): Promise<T> {
  const baseUrl = await window.api.getBackendUrl()
  if (!baseUrl) throw new Error('Backend not available')

  const response = await fetch(`${baseUrl}${url}`, options)
  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || response.statusText)
  }

  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
