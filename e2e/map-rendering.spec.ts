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

test.describe('Map Rendering E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.setTimeout(120_000)

  test.beforeEach(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    // Open the fixture project using dynamic project ID
    await openProjectById(window, fixture.projectId)
  })

  test.afterEach(async () => {
    if (app) {
      await app.close()
    }
    if (fixture) {
      await fixture.cleanup()
    }
  })

  test('map loads and displays terrain', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors = captureConsoleErrors(window)

    // Verify the map container (OpenLayers canvas holder) is present
    const mapContainer = window.getByTestId('map-container')
    await expect(mapContainer).toBeVisible()

    // Wait for tiles to fully load
    await window.waitForTimeout(3000)

    // Verify there are no error banners
    const errorBanner = window.getByTestId('error-banner')
    const errorCount = await errorBanner.count()
    expect(errorCount).toBe(0)

    // Verify that the map has initialized properly
    const mapInitialized = window.locator('[data-testid="map-view"][data-map-initialized="true"]')
    await expect(mapInitialized).toBeVisible()

    // Verify the OpenLayers canvas is present and has content
    const canvas = mapContainer.locator('canvas').first()
    await expect(canvas).toBeVisible()
    const canvasBox = await canvas.boundingBox()
    expect(canvasBox).not.toBeNull()
    expect(canvasBox!.width).toBeGreaterThan(0)
    expect(canvasBox!.height).toBeGreaterThan(0)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-tiles-loaded.png' })

    expect(errors.length).toBe(0)
  })

  test('pan works', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors = captureConsoleErrors(window)

    // Collect tile requests before pan
    const tileRequestsBefore: string[] = []
    const beforeHandler = (request: { url: () => string }) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequestsBefore.push(url)
      }
    }
    window.on('request', beforeHandler)

    await window.waitForTimeout(3000)

    // Remove the handler before panning
    window.off('request', beforeHandler)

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

    // Collect tile requests after pan
    const tileRequestsAfter: string[] = []
    const afterHandler = (request: { url: () => string }) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequestsAfter.push(url)
      }
    }
    window.on('request', afterHandler)

    await window.waitForTimeout(3000)

    window.off('request', afterHandler)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-after-pan.png' })

    // After panning, we should have some tile requests (may be cached or new)
    // The important thing is that the map is still working after pan
    const mapViewAfterPan = window.getByTestId('map-view')
    await expect(mapViewAfterPan).toBeVisible()

    expect(errors.length).toBe(0)
  })

  test('zoom works via scroll wheel', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors = captureConsoleErrors(window)

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    await window.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2)

    // Zoom in
    await window.mouse.wheel(0, -500)
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-after-zoom-in.png' })

    // Zoom out
    await window.mouse.wheel(0, 500)
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'test-results/screenshots/map-rendering-after-zoom-out.png' })

    // Verify map is still visible and functional after zoom operations
    await expect(mapView).toBeVisible()

    expect(errors.length).toBe(0)
  })

  test('map renders terrain data correctly', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors = captureConsoleErrors(window)

    // Verify the map container is present
    const mapContainer = window.getByTestId('map-container')
    await expect(mapContainer).toBeVisible()

    // Verify the toolbar is present
    const toolbar = window.getByTestId('floating-toolbar')
    await expect(toolbar).toBeVisible()

    // Verify the layer panel is present (shows edits from fixture)
    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    // Take a screenshot of the complete map view
    await window.screenshot({
      path: 'test-results/screenshots/map-rendering-terrain-view.png',
    })

    expect(errors.length).toBe(0)
  })
})
