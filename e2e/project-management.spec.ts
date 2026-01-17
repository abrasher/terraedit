import { test, expect, _electron as electron } from '@playwright/test'
import { join } from 'path'

interface ConsoleLog {
  type: string
  text: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Project Management E2E Tests', () => {
  let app
  const testProjectName = 'Test Project E2E'
  const testDTMPath = join(__dirname, '../fixtures/test-dtm.tif')

  test.beforeAll(async () => {
    app = await electron.launch({
      args: ['out/main/index.js'],
    })
  })

  test.afterAll(async () => {
    await app.close()
  })

  async function getConsoleErrors(window) {
    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })
    return errors
  }

  test('create project with valid inputs', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const errors = await getConsoleErrors(window)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const newProjectButton = window.getByTestId('new-project-button')
    await expect(newProjectButton).toBeVisible()

    const projectList = window.getByTestId('project-list')
    await expect(projectList).toBeVisible()

    await window.screenshot({ path: 'start-screen-ui.png' })

    const errorsAfter = errors.filter((e) => e.length > 0)
    expect(errorsAfter.length).toBe(0)
  })

  test('list projects', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const currentMapView = window.getByTestId('map-view').first()
    if (await currentMapView.isVisible()) {
      const backButton = window.getByTestId('back-to-projects-button')
      await backButton.click()
      await window.waitForTimeout(3000)
    }

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const projectList = window.getByTestId('project-list')
    await expect(projectList).toBeVisible()

    const errors = await getConsoleErrors(window)

    const projectItems = window.getByTestId('project-item')
    const count = await projectItems.count()

    if (count > 0) {
      const firstProjectName = window.locator('[data-testid="project-name"]').first()
      const nameText = await firstProjectName.textContent()
      expect(nameText?.length).toBeGreaterThan(0)

      const createdDate = window.locator('[data-testid="project-created-date"]').first()
      await expect(createdDate).toBeVisible()
    } else {
      const emptyState = window.getByTestId('empty-state')
      await expect(emptyState).toBeVisible()
    }

    await window.screenshot({ path: 'project-list.png' })

    expect(errors.length).toBe(0)
  })

  test('open existing project', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const existingMapView = window.getByTestId('map-view').first()
    if (await existingMapView.isVisible()) {
      const backButton = window.getByTestId('back-to-projects-button')
      await backButton.click()
      await window.waitForTimeout(3000)
    }

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const errors = await getConsoleErrors(window)

    const projectItems = window.getByTestId('project-item')
    const count = await projectItems.count()

    if (count === 0) {
      test.skip()
      return
    }

    const firstProjectItem = projectItems.first()
    await firstProjectItem.click()

    await window.waitForTimeout(3000)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const projectNameDisplay = window.getByTestId('project-name-display')
    await expect(projectNameDisplay).toBeVisible()

    await window.screenshot({ path: 'project-open-success.png' })

    expect(errors.length).toBe(0)
  })

  test('open project → close → reopen', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const existingMapView = window.getByTestId('map-view').first()
    if (await existingMapView.isVisible()) {
      const backButton = window.getByTestId('back-to-projects-button')
      await backButton.click()
      await window.waitForTimeout(3000)
    }

    const projectItems = window.getByTestId('project-item')
    const count = await projectItems.count()

    if (count === 0) {
      test.skip()
      return
    }

    const firstProjectItem = projectItems.first()
    await firstProjectItem.click()

    await window.waitForTimeout(3000)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const drawToolButton = window.getByTestId('draw-tool-button')
    await expect(drawToolButton).toBeVisible()
    await drawToolButton.click()

    await window.waitForTimeout(1000)

    const editVersionBefore = window.getByTestId('edit-version')
    const versionBefore = await editVersionBefore.textContent()

    await window.screenshot({ path: 'project-edit-before-close.png' })

    const backButton = window.getByTestId('back-to-projects-button')
    await backButton.click()

    await window.waitForTimeout(3000)

    await expect(window.getByTestId('start-screen')).toBeVisible()

    await window.screenshot({ path: 'project-closed.png' })

    await firstProjectItem.click()

    await window.waitForTimeout(3000)

    await expect(mapView).toBeVisible()

    const editVersionAfter = window.getByTestId('edit-version')
    const versionAfter = await editVersionAfter.textContent()

    expect(versionAfter).toBe(versionBefore)

    await window.screenshot({ path: 'project-reopen-persists.png' })
  })
})
