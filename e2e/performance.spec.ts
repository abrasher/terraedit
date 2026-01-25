import { expect } from '@playwright/test'
import { test } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  openProjectById,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'

interface PerformanceMetrics {
  startupTime: number
  tileLoadTimes: number[]
  editTimes: number[]
  undoRedoTimes: number[]
  memorySnapshots: number[]
}

test.describe.skip('Performance E2E Tests (Optional)', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture
  let metrics: PerformanceMetrics

  test.beforeAll(async () => {
    metrics = {
      startupTime: 0,
      tileLoadTimes: [],
      editTimes: [],
      undoRedoTimes: [],
      memorySnapshots: [],
    }

    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
  })

  test.afterAll(async () => {
    await app.close()
    await fixture.cleanup()
  })

  test('startup time < 3s', async () => {
    const startTime = Date.now()

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const endTime = Date.now()
    metrics.startupTime = endTime - startTime

    await window.screenshot({ path: 'test-results/screenshots/perf-startup-time.png' })

    expect(metrics.startupTime).toBeLessThan(3000)
  })

  test('tile load time < 100ms with cache hit rate > 80%', async () => {
    // Open the fixture project
    await openProjectById(window, 'test-project-001')

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const tileLoadPromises: Promise<void>[] = []
    let cacheHits = 0
    let totalRequests = 0

    window.on('console', (msg) => {
      if (msg.text().includes('tile-request')) {
        totalRequests++
        const startTime = Date.now()
        tileLoadPromises.push(
          new Promise((resolve) => {
            setTimeout(() => {
              const duration = Date.now() - startTime
              metrics.tileLoadTimes.push(duration)
              resolve()
            }, 0)
          })
        )
      }
      if (msg.text().includes('tile-cache-hit')) {
        cacheHits++
      }
    })

    await window.mouse.move(100, 100)
    await window.mouse.wheel(0, 100)
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'test-results/screenshots/perf-tile-loading.png' })

    const cacheHitRate = totalRequests > 0 ? (cacheHits / totalRequests) * 100 : 100

    expect(cacheHitRate).toBeGreaterThan(80)

    if (metrics.tileLoadTimes.length > 0) {
      const avgTileLoadTime =
        metrics.tileLoadTimes.reduce((a, b) => a + b, 0) / metrics.tileLoadTimes.length
      expect(avgTileLoadTime).toBeLessThan(100)
    }
  })

  test('large edit count (100+) maintains responsiveness', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const drawButton = window.getByTestId('draw-tool')
    await drawButton.click()

    for (let i = 0; i < 100; i++) {
      const editStartTime = Date.now()

      await window.mouse.move(200 + (i % 10) * 20, 200 + Math.floor(i / 10) * 20)
      await window.mouse.down()
      await window.mouse.up()

      const editDuration = Date.now() - editStartTime
      metrics.editTimes.push(editDuration)
    }

    await window.screenshot({ path: 'test-results/screenshots/perf-100-edits.png' })

    const avgEditTime = metrics.editTimes.reduce((a, b) => a + b, 0) / metrics.editTimes.length
    expect(avgEditTime).toBeLessThan(100)

    const isResponsive = avgEditTime < 50
    expect(isResponsive).toBe(true)
  })

  test('undo/redo remains fast with many edits', async () => {
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const undoButton = window.getByTestId('undo-button')
    const redoButton = window.getByTestId('redo-button')

    for (let i = 0; i < 10; i++) {
      const undoStartTime = Date.now()

      await undoButton.click()
      await window.waitForTimeout(100)

      const undoDuration = Date.now() - undoStartTime
      metrics.undoRedoTimes.push(undoDuration)
    }

    for (let i = 0; i < 10; i++) {
      const redoStartTime = Date.now()

      await redoButton.click()
      await window.waitForTimeout(100)

      const redoDuration = Date.now() - redoStartTime
      metrics.undoRedoTimes.push(redoDuration)
    }

    await window.screenshot({ path: 'test-results/screenshots/perf-undo-redo.png' })

    const avgUndoRedoTime =
      metrics.undoRedoTimes.reduce((a, b) => a + b, 0) / metrics.undoRedoTimes.length
    expect(avgUndoRedoTime).toBeLessThan(200)
  })

  test('memory usage - no leaks over 10 minute session', async () => {
    const initialMemory = await window.evaluate(() => {
      if ('memory' in performance) {
        const memory = (performance as unknown as { memory: { usedJSHeapSize: number } }).memory
        return memory.usedJSHeapSize
      }
      return 0
    })

    metrics.memorySnapshots.push(initialMemory)

    const startTime = Date.now()
    const duration = 10 * 60 * 1000

    const snapshotInterval = setInterval(async () => {
      const memory = await window.evaluate(() => {
        if ('memory' in performance) {
          const memory = (performance as unknown as { memory: { usedJSHeapSize: number } }).memory
          return memory.usedJSHeapSize
        }
        return 0
      })

      metrics.memorySnapshots.push(memory)

      if (Date.now() - startTime >= duration) {
        clearInterval(snapshotInterval)
      }
    }, 10_000)

    await window.waitForTimeout(duration)

    const finalMemory = await window.evaluate(() => {
      if ('memory' in performance) {
        const memory = (performance as unknown as { memory: { usedJSHeapSize: number } }).memory
        return memory.usedJSHeapSize
      }
      return 0
    })

    await window.screenshot({ path: 'test-results/screenshots/perf-memory-session.png' })

    if (initialMemory > 0 && finalMemory > 0) {
      const memoryGrowth = finalMemory - initialMemory
      const memoryGrowthPercent = (memoryGrowth / initialMemory) * 100

      expect(memoryGrowthPercent).toBeLessThan(50)
    }

    const hasSteadyGrowth = metrics.memorySnapshots.every((val, idx) => {
      if (idx === 0) return true
      return val <= metrics.memorySnapshots[idx - 1] * 1.5
    })

    expect(hasSteadyGrowth).toBe(true)
  })

  test('performance metrics summary', async () => {
    await window.screenshot({ path: 'test-results/screenshots/perf-summary.png' })

    console.log('Performance Metrics Summary:')
    console.log(`Startup Time: ${metrics.startupTime}ms`)
    console.log(
      `Average Tile Load Time: ${metrics.tileLoadTimes.length > 0 ? metrics.tileLoadTimes.reduce((a, b) => a + b, 0) / metrics.tileLoadTimes.length : 0}ms`
    )
    console.log(
      `Average Edit Time: ${metrics.editTimes.length > 0 ? metrics.editTimes.reduce((a, b) => a + b, 0) / metrics.editTimes.length : 0}ms`
    )
    console.log(
      `Average Undo/Redo Time: ${metrics.undoRedoTimes.length > 0 ? metrics.undoRedoTimes.reduce((a, b) => a + b, 0) / metrics.undoRedoTimes.length : 0}ms`
    )
    console.log(`Memory Snapshots: ${metrics.memorySnapshots.length} samples`)

    expect(metrics.startupTime).toBeGreaterThan(0)
  })
})
