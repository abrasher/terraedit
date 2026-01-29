import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  openProjectById,
  getEditCount,
} from './helpers/electron-test'
import type { TestFixture } from './helpers/electron-test'

test.describe('Undo/Redo E2E Tests', () => {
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

  async function sendMenuAction(action: 'undo' | 'redo'): Promise<void> {
    await app.evaluate(({ BrowserWindow }, actionName) => {
      const win =
        BrowserWindow.getFocusedWindow() ??
        BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
      win?.webContents.send('menu-action', actionName)
    }, action)
    await window.waitForTimeout(300)
  }

  async function drawSimpleBerm(): Promise<void> {
    const bermTool = window.getByTestId('berm-tool-button')
    await expect(bermTool).toBeVisible()
    await bermTool.click()

    const map = window.getByTestId('map-container')
    const box = await map.boundingBox()
    if (!box) throw new Error('Map container not found')

    const p1 = { x: box.width * 0.25, y: box.height * 0.35 }
    const p2 = { x: box.width * 0.35, y: box.height * 0.5 }
    const p3 = { x: box.width * 0.45, y: box.height * 0.4 }

    await map.click({ position: p1, force: true })
    await window.waitForTimeout(150)
    await map.click({ position: p2, force: true })
    await window.waitForTimeout(150)
    await map.dblclick({ position: p3, force: true })
    await window.waitForTimeout(300)
  }

  test('fixture loads with 3 layers', async () => {
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(3)
  })

  test('drawing a berm adds a layer', async () => {
    const initialCount = await getEditCount(window)

    await drawSimpleBerm()
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)
  })

  test('undo removes newly created layer', async () => {
    const initialCount = await getEditCount(window)

    await drawSimpleBerm()
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)

    await sendMenuAction('undo')
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount)
  })

  test('redo restores undone layer', async () => {
    const initialCount = await getEditCount(window)

    await drawSimpleBerm()
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)

    await sendMenuAction('undo')
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount)

    await sendMenuAction('redo')
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 1)
  })

  test('multiple undo/redo works', async () => {
    const initialCount = await getEditCount(window)

    await drawSimpleBerm()
    await drawSimpleBerm()
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 2)

    await sendMenuAction('undo')
    await sendMenuAction('undo')
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount)

    await sendMenuAction('redo')
    await sendMenuAction('redo')
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount + 2)
  })

  test('undo delete restores layer', async () => {
    const initialCount = await getEditCount(window)
    expect(initialCount).toBeGreaterThan(0)

    const firstEdit = window.locator('[data-testid^="edit-item-"]').first()
    await firstEdit.hover()

    const firstTestId = await firstEdit.getAttribute('data-testid')
    if (!firstTestId) throw new Error('edit item missing data-testid')
    const layerId = firstTestId.replace('edit-item-', '')

    const deleteButton = window.getByTestId(`edit-delete-${layerId}`)
    await expect(deleteButton).toBeVisible()
    await deleteButton.click()

    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount - 1)

    await sendMenuAction('undo')
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialCount)
  })
})
