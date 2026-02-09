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

/**
 * Performance E2E Tests
 *
 * These tests verify that the app maintains acceptable performance characteristics.
 * Each test is independent and uses fresh app instances for isolation.
 */
test.describe('Performance E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.setTimeout(180_000) // 3 minutes for performance tests

  test.beforeEach(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
  })

  test.afterEach(async () => {
    if (app) {
      await app.close()
    }
    if (fixture) {
      await fixture.cleanup()
    }
  })

  test('app startup time is reasonable', async () => {
    const startTime = Date.now()

    // Wait for start screen to be visible (backend initialized)
    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible({ timeout: 30_000 })

    const startupTime = Date.now() - startTime

    await window.screenshot({ path: 'test-results/screenshots/perf-startup-time.png' })

    // App should start within 15 seconds (generous for CI environments)
    expect(startupTime).toBeLessThan(15_000)
    console.log(`Startup time: ${startupTime}ms`)
  })

  test('project opens within acceptable time', async () => {
    // Wait for start screen first
    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible({ timeout: 30_000 })

    const openStartTime = Date.now()

    // Open the fixture project
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const openTime = Date.now() - openStartTime

    await window.screenshot({ path: 'test-results/screenshots/perf-project-open.png' })

    // Project should open within 10 seconds
    expect(openTime).toBeLessThan(10_000)
    console.log(`Project open time: ${openTime}ms`)
  })

  test('drawing edits maintains responsiveness', async () => {
    // Wait for backend and open project
    await window.waitForTimeout(5000)
    await openProjectById(window, fixture.projectId)

    const errors = captureConsoleErrors(window)

    // Get initial count
    const initialCount = await getEditCount(window)

    // Draw 2 edits and measure total time (using proven pattern from drawing-tools.spec.ts)
    const drawTimes: number[] = []

    for (let i = 0; i < 2; i++) {
      const bermTool = window.getByTestId('berm-tool-button')
      await bermTool.click()
      await window.waitForTimeout(200)

      const drawStartTime = Date.now()

      // Draw a simple berm (same pattern as working tests)
      const map = window.getByTestId('map-container')
      const box = await map.boundingBox()
      if (!box) throw new Error('Map container not found')

      const offsetX = (i * 15) / 100
      const offsetY = (i * 10) / 100

      const points = [
        { x: 0.1 + offsetX, y: 0.1 + offsetY },
        { x: 0.2 + offsetX, y: 0.15 + offsetY },
        { x: 0.3 + offsetX, y: 0.1 + offsetY },
      ]

      for (let j = 0; j < points.length - 1; j++) {
        const p = points[j]
        await map.click({
          position: { x: box.width * p.x, y: box.height * p.y },
          force: true,
        })
        await window.waitForTimeout(150)
      }

      // Double-click to finish
      const lastPoint = points.at(-1)
      if (!lastPoint) throw new Error('No points provided')
      await map.dblclick({
        position: { x: box.width * lastPoint.x, y: box.height * lastPoint.y },
        force: true,
      })
      await window.waitForTimeout(300)

      // Wait for edit to be created
      await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + i + 1)

      const drawTime = Date.now() - drawStartTime
      drawTimes.push(drawTime)
    }

    await window.screenshot({ path: 'test-results/screenshots/perf-drawing.png' })

    // Each draw operation should complete within 5 seconds
    const maxDrawTime = Math.max(...drawTimes)
    expect(maxDrawTime).toBeLessThan(5000)

    // Average draw time should be under 3 seconds
    const avgDrawTime = drawTimes.reduce((a, b) => a + b, 0) / drawTimes.length
    expect(avgDrawTime).toBeLessThan(3000)

    console.log(`Draw times: ${drawTimes.map((t) => `${t}ms`).join(', ')}`)
    console.log(`Average draw time: ${avgDrawTime}ms`)

    expect(errors.length).toBe(0)
  })

  test('map panning remains smooth', async () => {
    // Wait for backend and open project
    await window.waitForTimeout(5000)
    await openProjectById(window, fixture.projectId)

    const errors = captureConsoleErrors(window)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    // Perform multiple pan operations and measure responsiveness
    const panTimes: number[] = []

    for (let i = 0; i < 5; i++) {
      const panStartTime = Date.now()

      const startX = mapBox.x + mapBox.width / 2
      const startY = mapBox.y + mapBox.height / 2
      const direction = i % 4 // 0: left, 1: right, 2: up, 3: down
      const offset = 100

      let endX = startX
      let endY = startY

      switch (direction) {
        case 0:
          endX = startX - offset
          break
        case 1:
          endX = startX + offset
          break
        case 2:
          endY = startY - offset
          break
        case 3:
          endY = startY + offset
          break
      }

      await window.mouse.move(startX, startY)
      await window.mouse.down()
      await window.mouse.move(endX, endY)
      await window.mouse.up()

      await window.waitForTimeout(500) // Allow tiles to load

      const panTime = Date.now() - panStartTime
      panTimes.push(panTime)
    }

    await window.screenshot({ path: 'test-results/screenshots/perf-panning.png' })

    // Each pan should complete within 2 seconds
    const maxPanTime = Math.max(...panTimes)
    expect(maxPanTime).toBeLessThan(2000)

    console.log(`Pan times: ${panTimes.map((t) => `${t}ms`).join(', ')}`)

    expect(errors.length).toBe(0)
  })

  test('hillshade toggle is responsive', async () => {
    // Wait for backend and open project
    await window.waitForTimeout(5000)
    await openProjectById(window, fixture.projectId)

    const errors = captureConsoleErrors(window)

    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()

    const toggleTimes: number[] = []

    // Toggle hillshade multiple times
    for (let i = 0; i < 6; i++) {
      const toggleStartTime = Date.now()

      await hillshadeToggle.click()
      await window.waitForTimeout(500) // Allow rendering

      const toggleTime = Date.now() - toggleStartTime
      toggleTimes.push(toggleTime)
    }

    await window.screenshot({ path: 'test-results/screenshots/perf-hillshade-toggle.png' })

    // Each toggle should complete within 2 seconds
    const maxToggleTime = Math.max(...toggleTimes)
    expect(maxToggleTime).toBeLessThan(2000)

    console.log(`Hillshade toggle times: ${toggleTimes.map((t) => `${t}ms`).join(', ')}`)

    expect(errors.length).toBe(0)
  })
})
