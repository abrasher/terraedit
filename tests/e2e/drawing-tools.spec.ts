import { expect } from '@playwright/test'
import { test } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  openProjectById,
  captureConsoleErrors,
  getEditCount,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'

test.describe('Drawing Tools E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.setTimeout(120_000)

  test.beforeEach(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000)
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

  /**
   * Helper to draw a berm by clicking points and double-clicking to finish
   * Uses map-container which is the actual OpenLayers map element
   */
  async function drawBerm(points: Array<{ x: number; y: number }>) {
    const map = window.getByTestId('map-container')
    const box = await map.boundingBox()
    if (!box) throw new Error('Map container not found')

    // Click each point except the last
    for (let i = 0; i < points.length - 1; i++) {
      const p = points[i]
      await map.click({
        position: { x: box.width * p.x, y: box.height * p.y },
        force: true,
      })
      await window.waitForTimeout(150)
    }

    // Double-click the last point to finish
    const lastPoint = points.at(-1)
    if (!lastPoint) throw new Error('No points provided')
    await map.dblclick({
      position: { x: box.width * lastPoint.x, y: box.height * lastPoint.y },
      force: true,
    })
    await window.waitForTimeout(300)
  }

  /**
   * Helper to draw a polygon by clicking points and double-clicking to finish
   * Uses map-container which is the actual OpenLayers map element
   */
  async function drawPolygon(points: Array<{ x: number; y: number }>) {
    const map = window.getByTestId('map-container')
    const box = await map.boundingBox()
    if (!box) throw new Error('Map container not found')

    // Click each point except the last
    for (let i = 0; i < points.length - 1; i++) {
      const p = points[i]
      await map.click({
        position: { x: box.width * p.x, y: box.height * p.y },
        force: true,
      })
      await window.waitForTimeout(150)
    }

    // Double-click the last point to finish
    const lastPoint = points.at(-1)
    if (!lastPoint) throw new Error('No points provided')
    await map.dblclick({
      position: { x: box.width * lastPoint.x, y: box.height * lastPoint.y },
      force: true,
    })
    await window.waitForTimeout(300)
  }

  test('draw berm (LineString)', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count (fixture has 3 edits)
    const initialCount = await getEditCount(window)
    expect(initialCount).toBe(3)

    // Select berm tool
    const bermTool = window.getByTestId('berm-tool-button')
    await expect(bermTool).toBeVisible()
    await bermTool.click()
    await window.waitForTimeout(200)

    // Verify map is visible before drawing
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Draw a simple 3-point berm (using same coordinates as proven undo-redo test)
    await drawBerm([
      { x: 0.25, y: 0.35 },
      { x: 0.35, y: 0.5 },
      { x: 0.45, y: 0.4 },
    ])

    // Wait for the edit to be created
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)

    // Verify layer panel shows the new edit
    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/drawing-berm-completed.png' })

    expect(errors.length).toBe(0)
  })

  test('draw polygon region', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count
    const initialCount = await getEditCount(window)
    expect(initialCount).toBe(3)

    // Select polygon tool
    const polygonTool = window.getByTestId('polygon-tool-button')
    await expect(polygonTool).toBeVisible()
    await polygonTool.click()
    await window.waitForTimeout(200)

    // Verify map is visible before drawing
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Draw a square polygon
    await drawPolygon([
      { x: 0.2, y: 0.2 },
      { x: 0.4, y: 0.2 },
      { x: 0.4, y: 0.4 },
      { x: 0.2, y: 0.4 },
    ])

    // Wait for the edit to be created
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)

    // Verify layer panel shows the new edit
    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/drawing-polygon-completed.png' })

    expect(errors.length).toBe(0)
  })

  test('draw channel (LineString)', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count
    const initialCount = await getEditCount(window)
    expect(initialCount).toBe(3)

    // Select channel tool
    const channelTool = window.getByTestId('channel-tool-button')
    await expect(channelTool).toBeVisible()
    await channelTool.click()
    await window.waitForTimeout(200)

    // Verify map is visible before drawing
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Draw a channel (same as berm - LineString)
    await drawBerm([
      { x: 0.25, y: 0.55 },
      { x: 0.35, y: 0.6 },
      { x: 0.45, y: 0.55 },
    ])

    // Wait for the edit to be created
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)

    // Verify layer panel shows the new edit
    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/drawing-channel-completed.png' })

    expect(errors.length).toBe(0)
  })

  test('draw multiple edits', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count
    const initialCount = await getEditCount(window)
    expect(initialCount).toBe(3)

    // Verify map is visible before drawing
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Draw 3 berms in different positions
    for (let i = 0; i < 3; i++) {
      // Select berm tool
      const bermTool = window.getByTestId('berm-tool-button')
      await bermTool.click()
      await window.waitForTimeout(200)

      const offsetX = (i * 15) / 100
      const offsetY = (i * 10) / 100

      await drawBerm([
        { x: 0.1 + offsetX, y: 0.1 + offsetY },
        { x: 0.2 + offsetX, y: 0.15 + offsetY },
        { x: 0.3 + offsetX, y: 0.1 + offsetY },
      ])

      // Wait for edit to be created before drawing next
      await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + i + 1)
    }

    // Verify we have 3 more edits (total 6)
    const finalCount = await getEditCount(window)
    expect(finalCount).toBe(initialCount + 3)

    await window.screenshot({ path: 'test-results/screenshots/drawing-multiple-edits.png' })

    expect(errors.length).toBe(0)
  })

  test('delete edit', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count
    const initialCount = await getEditCount(window)
    expect(initialCount).toBeGreaterThan(0)

    // Get the first edit item and hover over it to reveal controls
    const firstEdit = window.locator('[data-testid^="edit-item-"]').first()
    await expect(firstEdit).toBeVisible()
    await firstEdit.hover()

    // Get the layer id from the data-testid
    const firstTestId = await firstEdit.getAttribute('data-testid')
    if (!firstTestId) throw new Error('Edit item missing data-testid')
    const layerId = firstTestId.replace('edit-item-', '')

    // Click delete button
    const deleteButton = window.getByTestId(`edit-delete-${layerId}`)
    await expect(deleteButton).toBeVisible()
    await deleteButton.click()

    // Wait for edit to be deleted
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount - 1)

    await window.screenshot({ path: 'test-results/screenshots/drawing-delete-edit.png' })

    expect(errors.length).toBe(0)
  })

  test('switch between tools', async () => {
    const errors = captureConsoleErrors(window)

    // Start with select tool (initially pressed when no draw mode)
    const selectTool = window.getByTestId('draw-tool-button')
    await expect(selectTool).toBeVisible()
    await expect(selectTool).toHaveAttribute('aria-pressed', 'true')

    // Switch to berm tool
    const bermTool = window.getByTestId('berm-tool-button')
    await bermTool.click()
    await window.waitForTimeout(100)
    await expect(bermTool).toHaveAttribute('aria-pressed', 'true')
    await expect(selectTool).toHaveAttribute('aria-pressed', 'false')

    // Switch to polygon tool
    const polygonTool = window.getByTestId('polygon-tool-button')
    await polygonTool.click()
    await window.waitForTimeout(100)
    await expect(polygonTool).toHaveAttribute('aria-pressed', 'true')
    await expect(bermTool).toHaveAttribute('aria-pressed', 'false')

    // Switch to channel tool
    const channelTool = window.getByTestId('channel-tool-button')
    await channelTool.click()
    await window.waitForTimeout(100)
    await expect(channelTool).toHaveAttribute('aria-pressed', 'true')
    await expect(polygonTool).toHaveAttribute('aria-pressed', 'false')

    // Switch back to select tool
    await selectTool.click()
    await window.waitForTimeout(100)
    await expect(selectTool).toHaveAttribute('aria-pressed', 'true')
    await expect(channelTool).toHaveAttribute('aria-pressed', 'false')

    await window.screenshot({ path: 'test-results/screenshots/drawing-tool-switching.png' })

    expect(errors.length).toBe(0)
  })

  test('layer visibility toggle', async () => {
    const errors = captureConsoleErrors(window)

    // Get the first edit item
    const firstEdit = window.locator('[data-testid^="edit-item-"]').first()
    await expect(firstEdit).toBeVisible()
    await firstEdit.hover()

    // Get the layer id from the data-testid
    const firstTestId = await firstEdit.getAttribute('data-testid')
    if (!firstTestId) throw new Error('Edit item missing data-testid')
    const layerId = firstTestId.replace('edit-item-', '')

    // Find and click visibility toggle
    const visibilityToggle = window.getByTestId(`edit-visibility-toggle-${layerId}`)
    await expect(visibilityToggle).toBeVisible()

    // Toggle off
    await visibilityToggle.click()
    await window.waitForTimeout(300)

    // Toggle back on
    await visibilityToggle.click()
    await window.waitForTimeout(300)

    await window.screenshot({ path: 'test-results/screenshots/drawing-visibility-toggle.png' })

    expect(errors.length).toBe(0)
  })
})
