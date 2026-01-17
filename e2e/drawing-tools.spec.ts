import { test, expect, _electron as electron } from '@playwright/test'

interface ConsoleLog {
  type: string
  text: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Drawing Tools E2E Tests', () => {
  let app
  let window

  // NOTE: beforeAll will fail because it attempts to create a project via native dialogs.
  // This is expected since all tests are skipped.
  test.beforeAll(async () => {
    app = await electron.launch({
      args: ['out/main/index.js'],
    })

    window = await app.firstWindow()

    await window.waitForTimeout(5000)

    await window.click('button:has-text("New Project")')
    await window.waitForTimeout(2000)
  })

  test.afterAll(async () => {
    await app.close()
  })

  const captureConsoleErrors = (w): string[] => {
    const errors: string[] = []
    w.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })
    return errors
  }

  // TODO: Enable this test when:
  // 1. Native dialogs can be mocked (to create/open project without user interaction), OR
  // 2. A test project with DTM/COG files is pre-created in a known location
  // 3. Test IDs are added to FloatingToolbar components (berm, cut, fill tool buttons)
  // 4. Test IDs are added to LayerPanel components (edit items)
  // 5. Test IDs are added to finish-drawing and delete-edit buttons
  //
  // These tests require a project to be loaded and map view to be visible.
  // Creating a project requires native dialogs (file open, save) which cannot be automated
  // in Electron E2E tests without mocking the dialog APIs.
  test.skip('draw berm (LineString)', async () => {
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

    await window.screenshot({ path: 'drawing-berm-completed.png' })

    expect(errors.length).toBe(0)
  })

  // TODO: See draw berm test above for requirements to enable
  test.skip('draw cut region (Polygon)', async () => {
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

    await window.screenshot({ path: 'drawing-cut-completed.png' })

    expect(errors.length).toBe(0)
  })

  // TODO: See draw berm test above for requirements to enable
  test.skip('draw fill region (Polygon)', async () => {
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

    await window.screenshot({ path: 'drawing-fill-completed.png' })

    expect(errors.length).toBe(0)
  })

  // TODO: See draw berm test above for requirements to enable
  test.skip('draw multiple edits', async () => {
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

    await window.screenshot({ path: 'drawing-multiple-edits.png' })

    expect(errors.length).toBe(0)
  })

  // TODO: See draw berm test above for requirements to enable
  test.skip('delete edit', async () => {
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

    await window.screenshot({ path: 'drawing-delete-edit.png' })

    expect(errors.length).toBe(0)
  })
})
