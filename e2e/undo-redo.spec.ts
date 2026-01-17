import { test, expect, _electron as electron } from '@playwright/test'

interface ConsoleLog {
  type: string
  text: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Undo/Redo E2E Tests', () => {
  const SKIP_REASON =
    'Undo/Redo tests are disabled because:\n' +
    '1. They require a project to be created/opened first (requires native dialogs which cannot be automated)\n' +
    '2. Test IDs are missing from components (undo-button, redo-button, edit items, etc.)\n' +
    'TODO: Enable these tests once:\n' +
    '  a) Native dialogs can be mocked, OR\n' +
    '  b) A test project with DTM/COG files is pre-created, OR\n' +
    '  c) Test IDs are added to undo/redo controls and LayerPanel components'

  test.beforeAll(() => {
    console.log(SKIP_REASON)
  })

  let app
  let window

  test.beforeAll(async () => {
    app = await electron.launch({
      args: ['out/main/index.js'],
    })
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

  const getEditVersionFromTileRequest = async (w): Promise<number | null> => {
    const tileRequests: string[] = []
    w.on('response', (response) => {
      if (response.url().includes('/tiles/')) {
        tileRequests.push(response.url())
      }
    })
    await w.waitForTimeout(500)

    if (tileRequests.length === 0) return null

    const lastRequest = tileRequests[tileRequests.length - 1]
    const match = lastRequest.match(/\bv=(\d+)\b/)
    return match ? parseInt(match[1], 10) : null
  }

  const drawSimpleBerm = async (w): Promise<void> => {
    const bermTool = w.getByTestId('tool-berm')
    await expect(bermTool).toBeVisible()
    await bermTool.click()

    const mapView = w.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const mapBounds = await mapView.boundingBox()
    if (mapBounds) {
      await mapView.click({ position: { x: mapBounds.width * 0.3, y: mapBounds.height * 0.3 } })
      await w.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.5, y: mapBounds.height * 0.5 } })
      await w.waitForTimeout(300)

      await mapView.click({ position: { x: mapBounds.width * 0.7, y: mapBounds.height * 0.4 } })
      await w.waitForTimeout(300)
    }

    const finishButton = w.getByTestId('finish-drawing')
    await expect(finishButton).toBeVisible()
    await finishButton.click()

    await w.waitForTimeout(1000)
  }

  const getEditCount = async (w): Promise<number> => {
    const editItems = w.getByTestId(/^edit-item-/)
    return await editItems.count()
  }

  test.skip('Undo removes edit', async () => {
    console.log(SKIP_REASON)
    const errors = captureConsoleErrors(window)

    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    await drawSimpleBerm(window)

    const initialEditCount = await getEditCount(window)
    const initialVersion = await getEditVersionFromTileRequest(window)

    await window.keyboard.press('Meta+z')
    await window.waitForTimeout(1000)

    const undoEditCount = await getEditCount(window)
    const undoVersion = await getEditVersionFromTileRequest(window)

    expect(undoEditCount).toBe(initialEditCount - 1)
    expect(undoVersion).toBeLessThan(initialVersion ?? Infinity)

    await window.screenshot({ path: 'undo-single-edit.png' })

    expect(errors.length).toBe(0)
  })

  test.skip('Redo restores edit', async () => {
    console.log(SKIP_REASON)
    const errors = captureConsoleErrors(window)

    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    await drawSimpleBerm(window)

    const initialEditCount = await getEditCount(window)

    await window.keyboard.press('Meta+z')
    await window.waitForTimeout(1000)

    const undoEditCount = await getEditCount(window)
    expect(undoEditCount).toBe(initialEditCount - 1)

    await window.keyboard.press('Meta+Shift+z')
    await window.waitForTimeout(1000)

    const redoEditCount = await getEditCount(window)
    expect(redoEditCount).toBe(initialEditCount)

    await window.screenshot({ path: 'redo-single-edit.png' })

    expect(errors.length).toBe(0)
  })

  test.skip('Undo multiple edits', async () => {
    console.log(SKIP_REASON)
    const errors = captureConsoleErrors(window)

    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    for (let i = 0; i < 3; i++) {
      await drawSimpleBerm(window)
    }

    const initialEditCount = await getEditCount(window)
    expect(initialEditCount).toBeGreaterThanOrEqual(3)

    await window.screenshot({ path: 'undo-multiple-before.png' })

    for (let i = 0; i < 3; i++) {
      await window.keyboard.press('Meta+z')
      await window.waitForTimeout(1000)
    }

    const finalEditCount = await getEditCount(window)
    expect(finalEditCount).toBeLessThan(initialEditCount)

    await window.screenshot({ path: 'undo-multiple-edits.png' })

    expect(errors.length).toBe(0)
  })

  test.skip('Redo multiple edits', async () => {
    console.log(SKIP_REASON)
    const errors = captureConsoleErrors(window)

    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    for (let i = 0; i < 3; i++) {
      await drawSimpleBerm(window)
    }

    const initialEditCount = await getEditCount(window)
    expect(initialEditCount).toBeGreaterThanOrEqual(3)

    for (let i = 0; i < 3; i++) {
      await window.keyboard.press('Meta+z')
      await window.waitForTimeout(1000)
    }

    const undoEditCount = await getEditCount(window)
    expect(undoEditCount).toBeLessThan(initialEditCount)

    for (let i = 0; i < 3; i++) {
      await window.keyboard.press('Meta+Shift+z')
      await window.waitForTimeout(1000)
    }

    const finalEditCount = await getEditCount(window)
    expect(finalEditCount).toBe(initialEditCount)

    await window.screenshot({ path: 'redo-multiple-edits.png' })

    expect(errors.length).toBe(0)
  })

  test.skip('Undo/Redo keyboard shortcuts', async () => {
    console.log(SKIP_REASON)
    const errors = captureConsoleErrors(window)

    window = await app.firstWindow()
    await window.waitForTimeout(5000)

    await drawSimpleBerm(window)

    const initialEditCount = await getEditCount(window)

    const undoButton = window.getByTestId('undo-button')
    await expect(undoButton).toBeVisible()
    await undoButton.click()
    await window.waitForTimeout(1000)

    const undoViaButtonCount = await getEditCount(window)
    expect(undoViaButtonCount).toBe(initialEditCount - 1)

    const redoButton = window.getByTestId('redo-button')
    await expect(redoButton).toBeVisible()
    await redoButton.click()
    await window.waitForTimeout(1000)

    const redoViaButtonCount = await getEditCount(window)
    expect(redoViaButtonCount).toBe(initialEditCount)

    await window.screenshot({ path: 'undo-redo-buttons.png' })

    await window.keyboard.press('Meta+z')
    await window.waitForTimeout(1000)

    const undoViaShortcutCount = await getEditCount(window)
    expect(undoViaShortcutCount).toBe(initialEditCount - 1)

    await window.keyboard.press('Meta+Shift+z')
    await window.waitForTimeout(1000)

    const redoViaShortcutCount = await getEditCount(window)
    expect(redoViaShortcutCount).toBe(initialEditCount)

    await window.screenshot({ path: 'undo-redo-keyboard-shortcuts.png' })

    expect(errors.length).toBe(0)
  })
})
