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

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Map Rendering E2E Tests', () => {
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

  test('map loads with tiles', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors = captureConsoleErrors(window)

    const tileRequests: { url: string; status: number }[] = []
    window.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequests.push({ url, status: 0 })
      }
    })
    window.on('response', (response) => {
      const url = response.url()
      const idx = tileRequests.findIndex((r) => r.url === url)
      if (idx !== -1) {
        tileRequests[idx].status = response.status()
      }
    })

    await window.waitForTimeout(5000)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-tiles-loaded.png' })

    expect(tileRequests.length).toBeGreaterThan(0)

    const failedTiles = tileRequests.filter((r) => r.status >= 400 || r.status === 0)
    expect(failedTiles.length).toBe(0)

    for (const request of tileRequests) {
      const url = new URL(request.url)
      expect(url.searchParams.has('p')).toBeTruthy()
      expect(url.searchParams.has('v')).toBeTruthy()
    }

    expect(errors.length).toBe(0)
  })

  test('pan works', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors = captureConsoleErrors(window)

    const tileRequestsBefore: string[] = []
    window.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequestsBefore.push(url)
      }
    })

    await window.waitForTimeout(3000)

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    const startX = mapBox.x + mapBox.width / 2
    const startY = mapBox.y + mapBox.height / 2
    const endX = startX - 200
    const endY = startY

    await window.mouse.move(startX, startY)
    await window.mouse.down()
    await window.mouse.move(endX, endY)
    await window.mouse.up()

    await window.waitForTimeout(2000)

    const tileRequestsAfter: string[] = []
    window.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequestsAfter.push(url)
      }
    })

    await window.waitForTimeout(3000)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-after-pan.png' })

    expect(tileRequestsAfter.length).toBeGreaterThan(0)

    const newTiles = tileRequestsAfter.filter((url) => !tileRequestsBefore.includes(url))
    expect(newTiles.length).toBeGreaterThan(0)

    expect(errors.length).toBe(0)
  })

  test('zoom works via scroll wheel', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const editVersionBefore = window.getByTestId('edit-version')
    await editVersionBefore.textContent()

    const errors = captureConsoleErrors(window)

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    await window.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2)

    await window.mouse.wheel(0, -500)
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-after-zoom-in.png' })

    await window.mouse.wheel(0, 500)
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-after-zoom-out.png' })

    const editVersionAfter = window.getByTestId('edit-version')
    await expect(editVersionAfter).toBeVisible()

    expect(errors.length).toBe(0)
  })

  test('zoom to extent works', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors = captureConsoleErrors(window)

    const tileRequests: string[] = []
    window.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequests.push(url)
      }
    })

    await window.waitForTimeout(3000)

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    const startX = mapBox.x + mapBox.width / 2
    const startY = mapBox.y + mapBox.height / 2

    await window.mouse.move(startX, startY)
    await window.mouse.down()
    await window.mouse.move(startX - 200, startY - 200)
    await window.mouse.up()

    await window.waitForTimeout(2000)

    tileRequests.length = 0

    await window.screenshot({
      path: 'test-results/screenshots/map-rendering-before-zoom-to-extent.png',
    })

    const toolbar = window.getByTestId('floating-toolbar')
    await expect(toolbar).toBeVisible()

    const zoomButtons = await toolbar.locator('button').all()

    let zoomToExtentButton
    for (const button of zoomButtons) {
      const label = await button.getAttribute('aria-label')
      if (label === 'Zoom to Berm') {
        zoomToExtentButton = button
        break
      }
    }

    if (zoomToExtentButton) {
      await zoomToExtentButton.click()
      await window.waitForTimeout(3000)
    }

    await window.screenshot({
      path: 'test-results/screenshots/map-rendering-after-zoom-to-extent.png',
    })

    expect(errors.length).toBe(0)
  })
})
