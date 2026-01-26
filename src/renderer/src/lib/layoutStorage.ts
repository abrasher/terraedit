const STORAGE_KEY = 'dockview.layout.v1'

export function loadLayout(): object | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored ? (JSON.parse(stored) as object) : null
  } catch {
    console.warn('Failed to parse stored layout, clearing corrupted data')
    clearLayout()
    return null
  }
}

export function saveLayout(layout: object): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(layout))
}

export function clearLayout(): void {
  localStorage.removeItem(STORAGE_KEY)
}
