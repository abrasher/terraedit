import { expect } from '@playwright/test'
import { test } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  openProjectById,
  captureConsoleErrors,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'

interface NetworkRequest {
  url: string
  method: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Terrain Modification E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.beforeAll(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    // Open the fixture project
    await openProjectById(window, 'test-project-001')
  })

  test.afterAll(async () => {
    await app.close()
    await fixture.cleanup()
  })

  test('Edit changes tile data', async () => {
    const errors = captureConsoleErrors(window)

    const networkRequests: NetworkRequest[] = []
    window.on('request', (request) => {
      networkRequests.push({
        url: request.url(),
        method: request.method(),
      })
    })

    const bermToolButton = window.getByTestId('berm-tool-button')
    await expect(bermToolButton).toBeVisible()
    await bermToolButton.click()

    const mapCanvas = window.locator('canvas')
    await mapCanvas.click({ position: { x: 200, y: 200 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 300, y: 200 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 300, y: 300 } })

    await window.waitForTimeout(3000)

    const tileRequests = networkRequests.filter(
      (req) => req.url.includes('/tiles/') && req.url.includes('?')
    )

    expect(tileRequests.length).toBeGreaterThan(0)

    const lastTileRequest = tileRequests.at(-1)
    expect(lastTileRequest?.url).toMatch(/\bv=\d+\b/)

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-berm-drawn.png',
    })

    expect(errors.length).toBe(0)
  })

  test('Multiple edits apply correctly', async () => {
    const errors = captureConsoleErrors(window)

    const networkRequests: NetworkRequest[] = []
    window.on('request', (request) => {
      networkRequests.push({
        url: request.url(),
        method: request.method(),
      })
    })

    const bermToolButton = window.getByTestId('berm-tool-button')
    await expect(bermToolButton).toBeVisible()
    await bermToolButton.click()

    const mapCanvas = window.locator('canvas')
    await mapCanvas.click({ position: { x: 200, y: 200 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 300, y: 200 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 300, y: 300 } })

    await window.waitForTimeout(2000)

    const cutToolButton = window.getByTestId('cut-tool-button')
    await expect(cutToolButton).toBeVisible()
    await cutToolButton.click()

    await mapCanvas.click({ position: { x: 250, y: 250 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 350, y: 250 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 350, y: 350 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 250, y: 350 } })
    await mapCanvas.click({ position: { x: 250, y: 250 } })

    await window.waitForTimeout(2000)

    const fillToolButton = window.getByTestId('fill-tool-button')
    await expect(fillToolButton).toBeVisible()
    await fillToolButton.click()

    await mapCanvas.click({ position: { x: 400, y: 200 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 500, y: 200 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 500, y: 300 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 400, y: 300 } })
    await mapCanvas.click({ position: { x: 400, y: 200 } })

    await window.waitForTimeout(3000)

    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    const editItems = window.locator('[data-testid^="edit-item-"]')
    const editCount = await editItems.count()
    expect(editCount).toBeGreaterThanOrEqual(3)

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-multiple-edits.png',
    })

    const tileRequests = networkRequests.filter(
      (req) => req.url.includes('/tiles/') && req.url.includes('?')
    )

    const versionNumbers = tileRequests
      .map((req) => {
        const match = req.url.match(/\bv=(\d+)\b/)
        return match ? Number.parseInt(match[1], 10) : null
      })
      .filter((v): v is number => v !== null)

    if (versionNumbers.length > 0) {
      const maxVersion = Math.max(...versionNumbers)
      expect(maxVersion).toBeGreaterThanOrEqual(3)
    }

    expect(errors.length).toBe(0)
  })

  test('Layer order affects result', async () => {
    const errors = captureConsoleErrors(window)

    const networkRequests: NetworkRequest[] = []
    window.on('request', (request) => {
      networkRequests.push({
        url: request.url(),
        method: request.method(),
      })
    })

    const bermToolButton = window.getByTestId('berm-tool-button')
    await expect(bermToolButton).toBeVisible()
    await bermToolButton.click()

    const mapCanvas = window.locator('canvas')
    await mapCanvas.click({ position: { x: 200, y: 200 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 300, y: 200 } })

    await window.waitForTimeout(2000)

    const fillToolButton = window.getByTestId('fill-tool-button')
    await expect(fillToolButton).toBeVisible()
    await fillToolButton.click()

    await mapCanvas.click({ position: { x: 250, y: 250 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 350, y: 250 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 350, y: 350 } })
    await window.waitForTimeout(100)
    await mapCanvas.click({ position: { x: 250, y: 350 } })
    await mapCanvas.click({ position: { x: 250, y: 250 } })

    await window.waitForTimeout(2000)

    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    const firstEditItem = window.locator('[data-testid^="edit-item-"]').first()
    await firstEditItem.hover()

    const moveDownButton = window.getByTestId('move-layer-down')
    if (await moveDownButton.isVisible()) {
      await moveDownButton.click()
      await window.waitForTimeout(2000)
    }

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-layer-order.png',
    })

    const tileRequests = networkRequests.filter(
      (req) => req.url.includes('/tiles/') && req.url.includes('?')
    )

    expect(tileRequests.length).toBeGreaterThan(0)

    expect(errors.length).toBe(0)
  })

  test('Hillshade toggle', async () => {
    const errors = captureConsoleErrors(window)

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    const initialState = await hillshadeToggle.getAttribute('aria-checked')
    expect(initialState).toBe('false')

    await hillshadeToggle.click()
    await window.waitForTimeout(2000)

    const enabledState = await hillshadeToggle.getAttribute('aria-checked')
    expect(enabledState).toBe('true')

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-hillshade-on.png',
    })

    const hillshadeLayer = window.locator('.ol-layer-hillshade')
    await expect(hillshadeLayer).toBeVisible()

    await hillshadeToggle.click()
    await window.waitForTimeout(2000)

    const disabledState = await hillshadeToggle.getAttribute('aria-checked')
    expect(disabledState).toBe('false')

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-hillshade-off.png',
    })

    const elevationLayer = window.locator('.ol-layer-elevation')
    await expect(elevationLayer).toBeVisible()

    expect(errors.length).toBe(0)
  })

  test('No errors on hillshade toggle', async () => {
    const errors = captureConsoleErrors(window)

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    for (let i = 0; i < 5; i++) {
      await hillshadeToggle.click()
      await window.waitForTimeout(1000)
    }

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-hillshade-toggle-stress.png',
    })

    expect(errors.length).toBe(0)
  })
})
