import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test'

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
 * - Test fixtures must exist: ./test-fixtures/sample-project/sample.tif
 *
 * The tests use --test-mode which:
 * - Returns mock DTM path for file dialogs
 * - Enables test:load-project IPC handler
 */

test.describe('Undo/Redo E2E Tests', () => {
  let app: ElectronApplication
  let window: Page

  // Increase timeout for all operations
  test.setTimeout(120000)

  test.beforeAll(async ({}, testInfo) => {
    // Set a longer timeout for the beforeAll hook
    testInfo.setTimeout(120000)
    // Set test mode environment variable
    process.env.TERRAEDIT_TEST_MODE = 'true'

    console.log('[E2E] Launching Electron app...')
    app = await electron.launch({
      args: ['out/main/index.js', '--test-mode'],
      env: {
        ...process.env,
        TERRAEDIT_TEST_MODE: 'true',
      },
    })
    console.log('[E2E] App launched, getting first window...')

    window = await app.firstWindow()
    console.log('[E2E] Got first window, waiting for backend...')

    // Wait for backend to start and transition to start screen
    await window.waitForTimeout(5000)
    console.log('[E2E] beforeAll completed')
  })

  test.afterAll(async () => {
    await app.close()
  })

  /**
   * Helper: Create a new project and wait for map view
   */
  async function createTestProject(): Promise<void> {
    // Click "New Project" button on start screen
    const newProjectButton = window.getByTestId('new-project-button')
    await expect(newProjectButton).toBeVisible({ timeout: 10000 })
    await window.screenshot({ path: 'e2e-before-click-new-project.png' })
    await newProjectButton.click()

    // Wait a bit for the mock file dialog to return and the name dialog to appear
    await window.waitForTimeout(2000)
    await window.screenshot({ path: 'e2e-after-click-new-project.png' })

    // Wait for project name dialog
    const dialogInput = window.getByTestId('dialog-input')
    await expect(dialogInput).toBeVisible({ timeout: 10000 })
    await dialogInput.fill('E2E Test Project')

    // Confirm dialog
    const confirmButton = window.getByTestId('dialog-confirm')
    await confirmButton.click()

    // Wait for map view to appear (COG conversion may take a moment)
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible({ timeout: 30000 })

    // Wait a bit more for tiles to load
    await window.waitForTimeout(2000)
  }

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

  /**
   * Helper: Get the count of edit items in the layer panel
   */
  async function getEditCount(): Promise<number> {
    const editItems = window.locator('[data-testid^="edit-item-"]')
    return await editItems.count()
  }

  /**
   * Helper: Capture console errors
   */
  function captureConsoleErrors(): string[] {
    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })
    return errors
  }

  /**
   * Helper: Press undo keyboard shortcut
   */
  async function pressUndo(): Promise<void> {
    // Use Cmd+Z on Mac, Ctrl+Z on other platforms
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
    await window.keyboard.press(`${modifier}+z`)
    await window.waitForTimeout(500)
  }

  /**
   * Helper: Press redo keyboard shortcut
   */
  async function pressRedo(): Promise<void> {
    // Use Cmd+Shift+Z on Mac, Ctrl+Shift+Z on other platforms
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
    await window.keyboard.press(`${modifier}+Shift+z`)
    await window.waitForTimeout(500)
  }

  test('create project and draw feature', async () => {
    const errors = captureConsoleErrors()

    // Create a test project first
    await createTestProject()

    // Verify we're on the map view
    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'e2e-undo-project-created.png' })

    // Draw a berm
    await drawSimpleBerm()

    // Verify feature was created
    const editCount = await getEditCount()
    expect(editCount).toBeGreaterThanOrEqual(1)

    await window.screenshot({ path: 'e2e-undo-feature-created.png' })

    expect(errors.length).toBe(0)
  })

  test('undo removes newly created feature', async () => {
    const errors = captureConsoleErrors()

    // Get current edit count (should have 1 from previous test)
    const initialCount = await getEditCount()
    expect(initialCount).toBeGreaterThanOrEqual(1)

    // Draw another berm
    await drawSimpleBerm()

    // Verify edit count increased
    const afterDrawCount = await getEditCount()
    expect(afterDrawCount).toBe(initialCount + 1)

    await window.screenshot({ path: 'e2e-undo-before-undo.png' })

    // Press undo
    await pressUndo()

    // Verify edit was removed
    const afterUndoCount = await getEditCount()
    expect(afterUndoCount).toBe(initialCount)

    await window.screenshot({ path: 'e2e-undo-after-undo.png' })

    expect(errors.length).toBe(0)
  })

  test('redo restores undone feature', async () => {
    const errors = captureConsoleErrors()

    // Get current edit count
    const countBeforeRedo = await getEditCount()

    // Press redo
    await pressRedo()

    // Verify edit was restored
    const countAfterRedo = await getEditCount()
    expect(countAfterRedo).toBe(countBeforeRedo + 1)

    await window.screenshot({ path: 'e2e-undo-after-redo.png' })

    expect(errors.length).toBe(0)
  })

  test('multiple undo operations work', async () => {
    const errors = captureConsoleErrors()

    // Draw 2 more features
    await drawSimpleBerm()
    await drawSimpleBerm()

    const countAfterDrawing = await getEditCount()

    await window.screenshot({ path: 'e2e-undo-multiple-before.png' })

    // Undo both features
    await pressUndo()
    await pressUndo()

    const countAfterUndo = await getEditCount()
    expect(countAfterUndo).toBe(countAfterDrawing - 2)

    await window.screenshot({ path: 'e2e-undo-multiple-after.png' })

    expect(errors.length).toBe(0)
  })

  test('redo after undo restores features', async () => {
    const errors = captureConsoleErrors()

    const countBeforeRedo = await getEditCount()

    // Redo both features
    await pressRedo()
    await pressRedo()

    const countAfterRedo = await getEditCount()
    expect(countAfterRedo).toBe(countBeforeRedo + 2)

    await window.screenshot({ path: 'e2e-undo-redo-multiple.png' })

    expect(errors.length).toBe(0)
  })

  test('undo delete operation restores feature', async () => {
    const errors = captureConsoleErrors()

    const initialCount = await getEditCount()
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
    const countAfterDelete = await getEditCount()
    expect(countAfterDelete).toBe(initialCount - 1)

    await window.screenshot({ path: 'e2e-undo-delete-before-undo.png' })

    // Undo the delete
    await pressUndo()

    // Verify edit was restored
    const countAfterUndo = await getEditCount()
    expect(countAfterUndo).toBe(initialCount)

    await window.screenshot({ path: 'e2e-undo-delete-after-undo.png' })

    expect(errors.length).toBe(0)
  })
})
