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
test.describe.skip('Drawing Tools E2E Tests', () => {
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

  test('draw berm (LineString)', async () => {
    const errors = captureConsoleErrors(window)

    const bermTool = window.getByTestId('tool-berm')
    await expect(bermTool).toBeVisible()
    await bermTool.click()

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const mapBounds = await mapView.boundingBox()
    if (mapBounds) {
      await mapView.click({ position: { x: mapBounds.width * 0.3, y: mapBounds.height * 0.3 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.5, y: mapBounds.height * 0.5 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.7, y: mapBounds.height * 0.4 } })
      await window.waitForTimeout(300)
    }

    const finishButton = window.getByTestId('finish-drawing')
    await expect(finishButton).toBeVisible()
    await finishButton.click()

    await window.waitForTimeout(1000)

    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    const editItems = window.getByTestId(/^edit-item-/)
    await expect(editItems.first()).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/drawing-berm-completed.png' })

    expect(errors.length).toBe(0)
  })

  test('draw cut region (Polygon)', async () => {
    const errors = captureConsoleErrors(window)

    const cutTool = window.getByTestId('tool-cut')
    await expect(cutTool).toBeVisible()
    await cutTool.click()

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const mapBounds = await mapView.boundingBox()
    if (mapBounds) {
      await mapView.click({ position: { x: mapBounds.width * 0.2, y: mapBounds.height * 0.2 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.8, y: mapBounds.height * 0.2 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.8, y: mapBounds.height * 0.8 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.2, y: mapBounds.height * 0.8 } })
      await window.waitForTimeout(300)
    }

    const finishButton = window.getByTestId('finish-drawing')
    await expect(finishButton).toBeVisible()
    await finishButton.click()

    await window.waitForTimeout(1000)

    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    const editItems = window.getByTestId(/^edit-item-/)
    await expect(editItems.nth(1)).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/drawing-cut-completed.png' })

    expect(errors.length).toBe(0)
  })

  test('draw fill region (Polygon)', async () => {
    const errors = captureConsoleErrors(window)

    const fillTool = window.getByTestId('tool-fill')
    await expect(fillTool).toBeVisible()
    await fillTool.click()

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const mapBounds = await mapView.boundingBox()
    if (mapBounds) {
      await mapView.click({ position: { x: mapBounds.width * 0.4, y: mapBounds.height * 0.4 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.9, y: mapBounds.height * 0.4 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.9, y: mapBounds.height * 0.9 } })
      await window.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.4, y: mapBounds.height * 0.9 } })
      await window.waitForTimeout(300)
    }

    const finishButton = window.getByTestId('finish-drawing')
    await expect(finishButton).toBeVisible()
    await finishButton.click()

    await window.waitForTimeout(1000)

    const layerPanel = window.getByTestId('layer-panel')
    await expect(layerPanel).toBeVisible()

    const editItems = window.getByTestId(/^edit-item-/)
    await expect(editItems.nth(2)).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/drawing-fill-completed.png' })

    expect(errors.length).toBe(0)
  })

  test('draw multiple edits', async () => {
    const errors = captureConsoleErrors(window)

    const bermTool = window.getByTestId('tool-berm')
    await expect(bermTool).toBeVisible()

    for (let i = 0; i < 3; i++) {
      await bermTool.click()

      const mapView = window.getByTestId('map-view')
      const mapBounds = await mapView.boundingBox()
      if (mapBounds) {
        const offsetX = ((i * 20) % 40) + 10
        const offsetY = ((i * 15) % 30) + 10

        await mapView.click({
          position: { x: mapBounds.width * (offsetX / 100), y: mapBounds.height * (offsetY / 100) },
        })
        await window.waitForTimeout(300)

        await mapView.click({
          position: {
            x: mapBounds.width * ((offsetX + 30) / 100),
            y: mapBounds.height * ((offsetY + 20) / 100),
          },
        })
        await window.waitForTimeout(300)
      }

      const finishButton = window.getByTestId('finish-drawing')
      await finishButton.click()

      await window.waitForTimeout(500)
    }

    await window.waitForTimeout(1000)

    const editItems = window.getByTestId(/^edit-item-/)
    const count = await editItems.count()
    expect(count).toBeGreaterThanOrEqual(3)

    await window.screenshot({ path: 'test-results/screenshots/drawing-multiple-edits.png' })

    expect(errors.length).toBe(0)
  })

  test('delete edit', async () => {
    const errors = captureConsoleErrors(window)

    const editItems = window.getByTestId(/^edit-item-/)
    const initialCount = await editItems.count()
    expect(initialCount).toBeGreaterThan(0)

    const firstEdit = editItems.first()
    await expect(firstEdit).toBeVisible()
    await firstEdit.click()

    const deleteButton = window.getByTestId('delete-edit')
    await expect(deleteButton).toBeVisible()
    await deleteButton.click()

    await window.waitForTimeout(500)

    const finalCount = await editItems.count()
    expect(finalCount).toBe(initialCount - 1)

    await window.screenshot({ path: 'test-results/screenshots/drawing-delete-edit.png' })

    expect(errors.length).toBe(0)
  })
})
