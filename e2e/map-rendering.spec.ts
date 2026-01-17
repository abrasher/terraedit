import { test, expect, _electron as electron } from '@playwright/test'

interface ConsoleLog {
  type: string
  text: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Map Rendering E2E Tests', () => {
  let app

  test.beforeAll(async () => {
    app = await electron.launch({
      args: ['out/main/index.js'],
    })
  })

  test.afterAll(async () => {
    await app.close()
  })

  test.beforeEach(async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const projectItems = window.getByTestId('project-item')
    const count = await projectItems.count()

    if (count > 0) {
      await projectItems.first().click()
    }

    await window.waitForTimeout(3000)
  })

  test('map loads with tiles', async () => {
    test.skip(
      true,
      'SKIPPED: Requires native dialogs to create/open a project. TODO: Enable once (a) native dialogs can be mocked OR (b) test project with DTM/COG files is pre-created'
    )

    const window = await app.firstWindow()

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    const tileRequests: { url: string; status: number }[] = []
    const page = window
    page.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequests.push({ url, status: 0 })
      }
    })
    page.on('response', (response) => {
      const url = response.url()
      const idx = tileRequests.findIndex((r) => r.url === url)
      if (idx >= 0) {
        tileRequests[idx].status = response.status()
      }
    })

    await window.waitForTimeout(5000)

    await window.screenshot({ path: 'map-rendering-tiles-loaded.png' })

    expect(tileRequests.length).toBeGreaterThan(0)

    const failedTiles = tileRequests.filter((r) => r.status >= 400 || r.status === 0)
    expect(failedTiles.length).toBe(0)

    for (const request of tileRequests) {
      const url = new URL(request.url)
      expect(url.searchParams.has('p')).toBeTruthy()
      expect(url.searchParams.has('v')).toBeTruthy()
    }

    expect(errors.length).toBe(0)
  })

  test('pan works', async () => {
    test.skip(
      true,
      'SKIPPED: Requires native dialogs to create/open a project. TODO: Enable once (a) native dialogs can be mocked OR (b) test project with DTM/COG files is pre-created'
    )

    const window = await app.firstWindow()

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    const tileRequestsBefore: string[] = []
    const page = window
    page.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequestsBefore.push(url)
      }
    })

    await window.waitForTimeout(3000)

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    const startX = mapBox.x + mapBox.width / 2
    const startY = mapBox.y + mapBox.height / 2
    const endX = startX - 200
    const endY = startY

    await window.mouse.move(startX, startY)
    await window.mouse.down()
    await window.mouse.move(endX, endY)
    await window.mouse.up()

    await window.waitForTimeout(2000)

    const tileRequestsAfter: string[] = []
    page.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequestsAfter.push(url)
      }
    })

    await window.waitForTimeout(3000)

    await window.screenshot({ path: 'map-rendering-after-pan.png' })

    expect(tileRequestsAfter.length).toBeGreaterThan(0)

    const newTiles = tileRequestsAfter.filter((url) => !tileRequestsBefore.includes(url))
    expect(newTiles.length).toBeGreaterThan(0)

    expect(errors.length).toBe(0)
  })

  test('zoom works via scroll wheel', async () => {
    test.skip(
      true,
      'SKIPPED: Requires native dialogs to create/open a project. TODO: Enable once (a) native dialogs can be mocked OR (b) test project with DTM/COG files is pre-created'
    )

    const window = await app.firstWindow()

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const editVersionBefore = window.getByTestId('edit-version')
    const versionTextBefore = await editVersionBefore.textContent()

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    await window.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2)

    await window.mouse.wheel(0, -500)
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'map-rendering-after-zoom-in.png' })

    await window.mouse.wheel(0, 500)
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'map-rendering-after-zoom-out.png' })

    const editVersionAfter = window.getByTestId('edit-version')
    await expect(editVersionAfter).toBeVisible()

    expect(errors.length).toBe(0)
  })

  test('zoom to extent works', async () => {
    test.skip(
      true,
      'SKIPPED: Requires native dialogs to create/open a project. TODO: Enable once (a) native dialogs can be mocked OR (b) test project with DTM/COG files is pre-created'
    )

    const window = await app.firstWindow()

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    const tileRequests: string[] = []
    const page = window
    page.on('request', (request) => {
      const url = request.url()
      if (url.includes('/tiles/')) {
        tileRequests.push(url)
      }
    })

    await window.waitForTimeout(3000)

    const mapBox = await mapView.boundingBox()
    if (!mapBox) throw new Error('Map bounding box not found')

    const startX = mapBox.x + mapBox.width / 2
    const startY = mapBox.y + mapBox.height / 2

    await window.mouse.move(startX, startY)
    await window.mouse.down()
    await window.mouse.move(startX - 200, startY - 200)
    await window.mouse.up()

    await window.waitForTimeout(2000)

    tileRequests.length = 0

    await window.screenshot({ path: 'map-rendering-before-zoom-to-extent.png' })

    const toolbar = window.getByTestId('floating-toolbar')
    await expect(toolbar).toBeVisible()

    const zoomButtons = toolbar.locator('button').all()

    let zoomToExtentButton
    for (const button of zoomButtons) {
      const label = await button.getAttribute('aria-label')
      if (label === 'Zoom to Berm') {
        zoomToExtentButton = button
        break
      }
    }

    if (zoomToExtentButton) {
      await zoomToExtentButton.click()
      await window.waitForTimeout(3000)
    }

    await window.screenshot({ path: 'map-rendering-after-zoom-to-extent.png' })

    expect(errors.length).toBe(0)
  })
})
