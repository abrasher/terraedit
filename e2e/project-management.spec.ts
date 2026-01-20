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
test.describe.skip('Project Management E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.beforeAll(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000)
  })

  test.afterAll(async () => {
    await app.close()
    await fixture.cleanup()
  })

  test('start screen shows fixture project', async () => {
    const errors = captureConsoleErrors(window)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const newProjectButton = window.getByTestId('new-project-button')
    await expect(newProjectButton).toBeVisible()

    const projectList = window.getByTestId('project-list')
    await expect(projectList).toBeVisible()

    // With fixture, we should see the sample project
    const projectItem = window.getByTestId('project-item')
    await expect(projectItem.first()).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/start-screen-with-fixture.png' })

    const errorsAfter = errors.filter((e) => e.length > 0)
    expect(errorsAfter.length).toBe(0)
  })

  test('list projects shows fixture project', async () => {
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

    const errors = captureConsoleErrors(window)

    const projectItems = window.getByTestId('project-item')
    const count = await projectItems.count()
    expect(count).toBeGreaterThan(0)

    const firstProjectName = window.locator('[data-testid="project-name"]').first()
    const nameText = await firstProjectName.textContent()
    expect(nameText).toContain('Sample Test Project')

    await window.screenshot({ path: 'test-results/screenshots/project-list-with-fixture.png' })

    expect(errors.length).toBe(0)
  })

  test('open fixture project', async () => {
    const existingMapView = window.getByTestId('map-view').first()
    if (await existingMapView.isVisible()) {
      const backButton = window.getByTestId('back-to-projects-button')
      await backButton.click()
      await window.waitForTimeout(3000)
    }

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const errors = captureConsoleErrors(window)

    // Open the fixture project by ID
    await openProjectById(window, 'test-project-001')

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const projectNameDisplay = window.getByTestId('project-name-display')
    await expect(projectNameDisplay).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/fixture-project-opened.png' })

    expect(errors.length).toBe(0)
  })

  test('open project → close → reopen preserves state', async () => {
    // Ensure we're on the map view
    let mapView = window.getByTestId('map-view')
    if (!(await mapView.isVisible())) {
      await openProjectById(window, 'test-project-001')
    }

    await expect(mapView).toBeVisible()

    const editVersionBefore = window.getByTestId('edit-version')
    const versionBefore = await editVersionBefore.textContent()

    await window.screenshot({ path: 'test-results/screenshots/project-before-close.png' })

    // Close project
    const backButton = window.getByTestId('back-to-projects-button')
    await backButton.click()
    await window.waitForTimeout(3000)

    await expect(window.getByTestId('start-screen')).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/project-closed.png' })

    // Reopen
    await openProjectById(window, 'test-project-001')

    mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const editVersionAfter = window.getByTestId('edit-version')
    const versionAfter = await editVersionAfter.textContent()

    expect(versionAfter).toBe(versionBefore)

    await window.screenshot({ path: 'test-results/screenshots/project-reopened.png' })
  })
})
