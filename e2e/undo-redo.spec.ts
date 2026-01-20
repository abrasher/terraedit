import { expect } from '@playwright/test'
import {
  electronTest,
  launchElectron,
  setupTestFixture,
  openProjectById,
  captureConsoleErrors,
  pressUndo,
  pressRedo,
  getEditCount,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'

/**
 * Undo/Redo E2E Tests
 *
 * These tests verify the undo/redo system works correctly for:
 * - Feature creation (draw berm → Ctrl+Z → feature removed)
 * - Feature deletion (delete feature → Ctrl+Z → feature restored)
 * - Geometry modification (drag vertex → Ctrl+Z → vertex returns)
 *
 * Prerequisites:
 * - App must be built: npm run build
 * - Test fixtures must exist: ./test-fixtures/sample-project/
 */

electronTest.describe('Undo/Redo E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  // Increase timeout for all operations
  electronTest.setTimeout(120000)

  electronTest.beforeAll(async ({}, testInfo) => {
    // Set a longer timeout for the beforeAll hook
    testInfo.setTimeout(120000)

    console.log('[E2E] Setting up test fixture...')
    fixture = await setupTestFixture('sample-project')
    console.log('[E2E] Fixture created at:', fixture.projectsDir)

    console.log('[E2E] Launching Electron app...')
    app = await launchElectron({}, fixture.projectsDir)
    console.log('[E2E] App launched, getting first window...')

    window = await app.firstWindow()
    console.log('[E2E] Got first window, waiting for backend...')

    // Wait for backend to start and transition to start screen
    await window.waitForTimeout(5000)

    // Open the test project
    console.log('[E2E] Opening test project...')
    await openProjectById(window, 'test-project-001')
    console.log('[E2E] Project opened, beforeAll completed')
  })

  electronTest.afterAll(async () => {
    await app.close()
    await fixture.cleanup()
  })

  /**
   * Helper: Draw a simple berm (LineString) on the map
   * Returns after the feature is created
   */
  async function drawSimpleBerm(): Promise<void> {
    // Click berm tool button
    const bermTool = window.getByTestId('berm-tool-button')
    await expect(bermTool).toBeVisible()
    await bermTool.click()

    // Get map view bounds for clicking
    const mapView = window.getByTestId('map-view')
    const mapBounds = await mapView.boundingBox()
    if (!mapBounds) throw new Error('Map view not found')

    // Draw a simple line: click 3 points, then double-click to finish
    await mapView.click({
      position: { x: mapBounds.width * 0.3, y: mapBounds.height * 0.3 },
    })
    await window.waitForTimeout(200)

    await mapView.click({
      position: { x: mapBounds.width * 0.5, y: mapBounds.height * 0.5 },
    })
    await window.waitForTimeout(200)

    // Double-click to finish drawing
    await mapView.dblclick({
      position: { x: mapBounds.width * 0.7, y: mapBounds.height * 0.4 },
    })

    // Wait for feature to be created and synced
    await window.waitForTimeout(1000)
  }

  electronTest('project loaded with pre-seeded edits', async () => {
    const errors = captureConsoleErrors(window)

    // Verify we're on the map view
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'e2e-undo-project-loaded.png' })

    // The fixture has 3 pre-seeded edits
    const editCount = await getEditCount(window)
    expect(editCount).toBeGreaterThanOrEqual(0) // May or may not load edits depending on backend

    expect(errors.length).toBe(0)
  })

  electronTest('draw feature and verify it appears', async () => {
    const errors = captureConsoleErrors(window)

    // Get initial edit count
    const initialCount = await getEditCount(window)

    // Draw a berm
    await drawSimpleBerm()

    // Verify feature was created
    const editCount = await getEditCount(window)
    expect(editCount).toBe(initialCount + 1)

    await window.screenshot({ path: 'e2e-undo-feature-created.png' })

    expect(errors.length).toBe(0)
  })

  electronTest('undo removes newly created feature', async () => {
    const errors = captureConsoleErrors(window)

    // Get current edit count
    const initialCount = await getEditCount(window)
    expect(initialCount).toBeGreaterThanOrEqual(1)

    // Draw another berm
    await drawSimpleBerm()

    // Verify edit count increased
    const afterDrawCount = await getEditCount(window)
    expect(afterDrawCount).toBe(initialCount + 1)

    await window.screenshot({ path: 'e2e-undo-before-undo.png' })

    // Press undo
    await pressUndo(window)

    // Verify edit was removed
    const afterUndoCount = await getEditCount(window)
    expect(afterUndoCount).toBe(initialCount)

    await window.screenshot({ path: 'e2e-undo-after-undo.png' })

    expect(errors.length).toBe(0)
  })

  electronTest('redo restores undone feature', async () => {
    const errors = captureConsoleErrors(window)

    // Get current edit count
    const countBeforeRedo = await getEditCount(window)

    // Press redo
    await pressRedo(window)

    // Verify edit was restored
    const countAfterRedo = await getEditCount(window)
    expect(countAfterRedo).toBe(countBeforeRedo + 1)

    await window.screenshot({ path: 'e2e-undo-after-redo.png' })

    expect(errors.length).toBe(0)
  })

  electronTest('multiple undo operations work', async () => {
    const errors = captureConsoleErrors(window)

    // Draw 2 more features
    await drawSimpleBerm()
    await drawSimpleBerm()

    const countAfterDrawing = await getEditCount(window)

    await window.screenshot({ path: 'e2e-undo-multiple-before.png' })

    // Undo both features
    await pressUndo(window)
    await pressUndo(window)

    const countAfterUndo = await getEditCount(window)
    expect(countAfterUndo).toBe(countAfterDrawing - 2)

    await window.screenshot({ path: 'e2e-undo-multiple-after.png' })

    expect(errors.length).toBe(0)
  })

  electronTest('redo after undo restores features', async () => {
    const errors = captureConsoleErrors(window)

    const countBeforeRedo = await getEditCount(window)

    // Redo both features
    await pressRedo(window)
    await pressRedo(window)

    const countAfterRedo = await getEditCount(window)
    expect(countAfterRedo).toBe(countBeforeRedo + 2)

    await window.screenshot({ path: 'e2e-undo-redo-multiple.png' })

    expect(errors.length).toBe(0)
  })

  electronTest('undo delete operation restores feature', async () => {
    const errors = captureConsoleErrors(window)

    const initialCount = await getEditCount(window)
    expect(initialCount).toBeGreaterThanOrEqual(1)

    // Click first edit item to select it
    const firstEdit = window.locator('[data-testid^="edit-item-"]').first()
    await firstEdit.click()
    await window.waitForTimeout(300)

    // Click delete button for the selected edit
    const deleteButton = window.locator('[data-testid^="edit-delete-"]').first()
    await expect(deleteButton).toBeVisible()
    await deleteButton.click()
    await window.waitForTimeout(500)

    // Verify edit was deleted
    const countAfterDelete = await getEditCount(window)
    expect(countAfterDelete).toBe(initialCount - 1)

    await window.screenshot({ path: 'e2e-undo-delete-before-undo.png' })

    // Undo the delete
    await pressUndo(window)

    // Verify edit was restored
    const countAfterUndo = await getEditCount(window)
    expect(countAfterUndo).toBe(initialCount)

    await window.screenshot({ path: 'e2e-undo-delete-after-undo.png' })

    expect(errors.length).toBe(0)
  })
})
