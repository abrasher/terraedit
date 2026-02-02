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

/**
 * Error Handling E2E Tests
 *
 * These tests verify that the app handles various error conditions gracefully.
 * Tests focus on scenarios that can be triggered through the UI without requiring
 * complex mocking of Electron APIs.
 */
test.describe('Error Handling E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.setTimeout(120_000)

  test.beforeEach(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000)
  })

  test.afterEach(async () => {
    if (app) {
      await app.close()
    }
    if (fixture) {
      await fixture.cleanup()
    }
  })

  test('app starts without console errors', async () => {
    const errors = captureConsoleErrors(window)

    // Wait for start screen to appear
    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    // Verify no error banner is shown
    const errorBanner = window.getByTestId('error-banner')
    const errorBannerCount = await errorBanner.count()
    expect(errorBannerCount).toBe(0)

    await window.screenshot({ path: 'test-results/screenshots/error-handling-clean-start.png' })

    // No console errors should have occurred during startup
    expect(errors.length).toBe(0)
  })

  test('project opens without errors', async () => {
    const errors = captureConsoleErrors(window)

    // Open the fixture project
    await openProjectById(window, fixture.projectId)

    // Verify map view appears
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Verify no error dialog appeared
    const errorDialog = window.getByTestId('error-dialog')
    const errorDialogCount = await errorDialog.count()
    expect(errorDialogCount).toBe(0)

    await window.screenshot({ path: 'test-results/screenshots/error-handling-project-open.png' })

    expect(errors.length).toBe(0)
  })

  test('drawing operations do not cause errors', async () => {
    const errors = captureConsoleErrors(window)

    // Open project
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Select berm tool
    const bermTool = window.getByTestId('berm-tool-button')
    await bermTool.click()
    await window.waitForTimeout(200)

    // Draw a berm
    const map = window.getByTestId('map-container')
    const box = await map.boundingBox()
    if (!box) throw new Error('Map container not found')

    await map.click({ position: { x: box.width * 0.3, y: box.height * 0.3 }, force: true })
    await window.waitForTimeout(150)
    await map.click({ position: { x: box.width * 0.4, y: box.height * 0.35 }, force: true })
    await window.waitForTimeout(150)
    await map.dblclick({ position: { x: box.width * 0.5, y: box.height * 0.3 }, force: true })
    await window.waitForTimeout(500)

    // Switch to polygon tool
    const polygonTool = window.getByTestId('polygon-tool-button')
    await polygonTool.click()
    await window.waitForTimeout(200)

    // Draw a polygon
    await map.click({ position: { x: box.width * 0.6, y: box.height * 0.5 }, force: true })
    await window.waitForTimeout(150)
    await map.click({ position: { x: box.width * 0.7, y: box.height * 0.5 }, force: true })
    await window.waitForTimeout(150)
    await map.click({ position: { x: box.width * 0.7, y: box.height * 0.6 }, force: true })
    await window.waitForTimeout(150)
    await map.dblclick({ position: { x: box.width * 0.6, y: box.height * 0.6 }, force: true })
    await window.waitForTimeout(500)

    await window.screenshot({ path: 'test-results/screenshots/error-handling-drawing.png' })

    expect(errors.length).toBe(0)
  })

  test('rapid tool switching does not cause errors', async () => {
    const errors = captureConsoleErrors(window)

    // Open project
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Rapidly switch between tools
    const bermTool = window.getByTestId('berm-tool-button')
    const polygonTool = window.getByTestId('polygon-tool-button')
    const channelTool = window.getByTestId('channel-tool-button')
    const selectTool = window.getByTestId('draw-tool-button')

    for (let i = 0; i < 5; i++) {
      await bermTool.click()
      await window.waitForTimeout(50)
      await polygonTool.click()
      await window.waitForTimeout(50)
      await channelTool.click()
      await window.waitForTimeout(50)
      await selectTool.click()
      await window.waitForTimeout(50)
    }

    await window.screenshot({ path: 'test-results/screenshots/error-handling-tool-switching.png' })

    expect(errors.length).toBe(0)
  })

  test('navigation between screens does not cause errors', async () => {
    const errors = captureConsoleErrors(window)

    // Start at start screen
    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    // Open project
    await openProjectById(window, fixture.projectId)

    // Verify map view
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Navigate back to start screen
    const backButton = window.getByTestId('back-to-projects-button')
    await backButton.click()

    // Wait for start screen to appear
    await expect(startScreen).toBeVisible({ timeout: 10_000 })

    // Navigate to project again
    await openProjectById(window, fixture.projectId)
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/error-handling-navigation.png' })

    expect(errors.length).toBe(0)
  })

  test('layer operations do not cause errors', async () => {
    const errors = captureConsoleErrors(window)

    // Open project
    await openProjectById(window, fixture.projectId)

    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    // Get first edit item
    const editItems = window.locator('[data-testid^="edit-item-"]')
    const count = await editItems.count()
    expect(count).toBeGreaterThan(0)

    // Hover to reveal controls
    const firstEdit = editItems.first()
    await firstEdit.hover()
    await window.waitForTimeout(200)

    // Toggle visibility if available
    const firstTestId = await firstEdit.getAttribute('data-testid')
    if (firstTestId) {
      const layerId = firstTestId.replace('edit-item-', '')
      const visibilityToggle = window.getByTestId(`edit-visibility-toggle-${layerId}`)

      if (await visibilityToggle.isVisible()) {
        // Toggle off
        await visibilityToggle.click()
        await window.waitForTimeout(300)

        // Toggle on
        await visibilityToggle.click()
        await window.waitForTimeout(300)
      }
    }

    await window.screenshot({
      path: 'test-results/screenshots/error-handling-layer-operations.png',
    })

    expect(errors.length).toBe(0)
  })

  test('hillshade toggle stress test does not cause errors', async () => {
    const errors = captureConsoleErrors(window)

    // Open project
    await openProjectById(window, fixture.projectId)

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    // Toggle hillshade rapidly 10 times
    for (let i = 0; i < 10; i++) {
      await hillshadeToggle.click()
      await window.waitForTimeout(200)
    }

    await window.screenshot({
      path: 'test-results/screenshots/error-handling-hillshade-stress.png',
    })

    expect(errors.length).toBe(0)
  })
})
