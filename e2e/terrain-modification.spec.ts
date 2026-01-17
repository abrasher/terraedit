import { test, expect, _electron as electron } from '@playwright/test'

interface ConsoleLog {
  type: string
  text: string
}

interface NetworkRequest {
  url: string
  method: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Terrain Modification E2E Tests', () => {
  const SKIP_REASON =
    'Terrain modification tests are disabled because:\n' +
    '1. They require a project to be created/opened first (requires native dialogs which cannot be automated)\n' +
    '2. Test IDs are missing from components (berm-tool-button, hillshade-toggle, etc.)\n' +
    'TODO: Enable these tests once:\n' +
    '  a) Native dialogs can be mocked, OR\n' +
    '  b) A test project with DTM/COG files is pre-created, OR\n' +
    '  c) Test IDs are added to FloatingToolbar and LayerPanel components'

  test.beforeAll(() => {
    console.log(SKIP_REASON)
  })

  let app
  let window

  test.beforeAll(async () => {
    app = await electron.launch({
      args: ['out/main/index.js'],
    })
  })

  test.afterAll(async () => {
    await app.close()
  })

  test.beforeEach(async () => {
    window = await app.firstWindow()

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    const networkRequests: NetworkRequest[] = []
    window.on('request', (request) => {
      networkRequests.push({
        url: request.url(),
        method: request.method(),
      })
    })

    await window.waitForTimeout(5000)
  })

  test.skip('Edit changes tile data', async () => {
    console.log(SKIP_REASON)
    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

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

    const lastTileRequest = tileRequests[tileRequests.length - 1]
    expect(lastTileRequest.url).toMatch(/\bv=\d+\b/)

    await window.screenshot({ path: 'terrain-modification-berm-drawn.png' })

    expect(errors.length).toBe(0)
  })

  test.skip('Multiple edits apply correctly', async () => {
    console.log(SKIP_REASON)
    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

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

    await window.screenshot({ path: 'terrain-modification-multiple-edits.png' })

    const tileRequests = networkRequests.filter(
      (req) => req.url.includes('/tiles/') && req.url.includes('?')
    )

    const versionNumbers = tileRequests
      .map((req) => {
        const match = req.url.match(/\bv=(\d+)\b/)
        return match ? parseInt(match[1], 10) : null
      })
      .filter((v): v is number => v !== null)

    if (versionNumbers.length > 0) {
      const maxVersion = Math.max(...versionNumbers)
      expect(maxVersion).toBeGreaterThanOrEqual(3)
    }

    expect(errors.length).toBe(0)
  })

  test.skip('Layer order affects result', async () => {
    console.log(SKIP_REASON)
    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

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

    await window.screenshot({ path: 'terrain-modification-layer-order.png' })

    const tileRequests = networkRequests.filter(
      (req) => req.url.includes('/tiles/') && req.url.includes('?')
    )

    expect(tileRequests.length).toBeGreaterThan(0)

    expect(errors.length).toBe(0)
  })

  test.skip('Hillshade toggle', async () => {
    console.log(SKIP_REASON)
    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    const initialState = await hillshadeToggle.getAttribute('aria-checked')
    expect(initialState).toBe('false')

    await hillshadeToggle.click()
    await window.waitForTimeout(2000)

    const enabledState = await hillshadeToggle.getAttribute('aria-checked')
    expect(enabledState).toBe('true')

    await window.screenshot({ path: 'terrain-modification-hillshade-on.png' })

    const hillshadeLayer = window.locator('.ol-layer-hillshade')
    await expect(hillshadeLayer).toBeVisible()

    await hillshadeToggle.click()
    await window.waitForTimeout(2000)

    const disabledState = await hillshadeToggle.getAttribute('aria-checked')
    expect(disabledState).toBe('false')

    await window.screenshot({ path: 'terrain-modification-hillshade-off.png' })

    const elevationLayer = window.locator('.ol-layer-elevation')
    await expect(elevationLayer).toBeVisible()

    expect(errors.length).toBe(0)
  })

  test.skip('No errors on hillshade toggle', async () => {
    console.log(SKIP_REASON)
    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    for (let i = 0; i < 5; i++) {
      await hillshadeToggle.click()
      await window.waitForTimeout(1000)
    }

    await window.screenshot({ path: 'terrain-modification-hillshade-toggle-stress.png' })

    expect(errors.length).toBe(0)
  })
})
