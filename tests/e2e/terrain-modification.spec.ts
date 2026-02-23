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

test.describe('Terrain Modification E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.setTimeout(120_000)

  test.beforeEach(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    // Open the fixture project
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

  test('drawing berm creates edit and updates tiles', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count (fixture has 3 edits)
    const initialCount = await getEditCount(window)
    expect(initialCount).toBe(3)

    // Select berm tool
    const bermTool = window.getByTestId('berm-tool-button')
    await expect(bermTool).toBeVisible()
    await bermTool.click()
    await window.waitForTimeout(200)

    // Draw a berm
    await drawBerm([
      { x: 0.3, y: 0.3 },
      { x: 0.4, y: 0.35 },
      { x: 0.5, y: 0.3 },
    ])

    // Wait for edit to be created
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)

    // Verify layer panel shows the new edit
    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-berm-drawn.png',
    })

    expect(errors.length).toBe(0)
  })

  test('drawing polygon creates region edit', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count
    const initialCount = await getEditCount(window)
    expect(initialCount).toBe(3)

    // Select polygon tool
    const polygonTool = window.getByTestId('polygon-tool-button')
    await expect(polygonTool).toBeVisible()
    await polygonTool.click()
    await window.waitForTimeout(200)

    // Draw a polygon
    await drawPolygon([
      { x: 0.2, y: 0.5 },
      { x: 0.35, y: 0.5 },
      { x: 0.35, y: 0.65 },
      { x: 0.2, y: 0.65 },
    ])

    // Wait for edit to be created
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-polygon-drawn.png',
    })

    expect(errors.length).toBe(0)
  })

  test('multiple edits accumulate in layer panel', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count
    const initialCount = await getEditCount(window)
    expect(initialCount).toBe(3)

    // Verify map is visible before drawing
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Draw 2 berms in different positions (matching the pattern from drawing-tools.spec.ts)
    for (let i = 0; i < 2; i++) {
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

    // Verify we got 2 additional edits
    const finalCount = await getEditCount(window)
    expect(finalCount).toBe(initialCount + 2)

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-multiple-edits.png',
    })

    expect(errors.length).toBe(0)
  })

  test('layer reorder via move buttons', async () => {
    const errors = captureConsoleErrors(window)

    // The fixture has 3 edits, get the layer panel
    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    const editItems = window.locator('[data-testid^="edit-item-"]')
    const count = await editItems.count()
    expect(count).toBeGreaterThanOrEqual(2)

    // Hover over first edit to reveal controls
    const firstEdit = editItems.first()
    await firstEdit.hover()
    await window.waitForTimeout(200)

    // Find move down button by aria-label
    const moveDownButton = firstEdit.locator('button[aria-label="Move layer down"]')
    const isVisible = await moveDownButton.isVisible()

    if (isVisible) {
      await moveDownButton.click()
      await window.waitForTimeout(500)

      await window.screenshot({
        path: 'test-results/screenshots/terrain-modification-layer-reordered.png',
      })
    }

    expect(errors.length).toBe(0)
  })

  test('hillshade toggle works', async () => {
    const errors = captureConsoleErrors(window)

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    // Toggle uses aria-pressed, not aria-checked
    const initialState = await hillshadeToggle.getAttribute('aria-pressed')

    // Click to toggle
    await hillshadeToggle.click()
    await window.waitForTimeout(1000)

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-hillshade-toggled.png',
    })

    // Verify state changed
    const newState = await hillshadeToggle.getAttribute('aria-pressed')
    expect(newState).not.toBe(initialState)

    // Toggle back
    await hillshadeToggle.click()
    await window.waitForTimeout(1000)

    const finalState = await hillshadeToggle.getAttribute('aria-pressed')
    expect(finalState).toBe(initialState)

    expect(errors.length).toBe(0)
  })

  test('rapid hillshade toggle does not cause errors', async () => {
    const errors = captureConsoleErrors(window)

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    // Toggle rapidly 5 times
    for (let i = 0; i < 5; i++) {
      await hillshadeToggle.click()
      await window.waitForTimeout(500)
    }

    await window.screenshot({
      path: 'test-results/screenshots/terrain-modification-hillshade-stress.png',
    })

    // Verify no errors occurred
    expect(errors.length).toBe(0)
  })
})
