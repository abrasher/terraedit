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

test.describe('TerraEdit E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.setTimeout(120_000)

  test.beforeEach(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000) // Wait for backend to initialize
  })

  test.afterEach(async () => {
    if (app) {
      await app.close()
    }
    if (fixture) {
      await fixture.cleanup()
    }
  })

  test('app launches and shows correct title', async () => {
    await expect(window).toHaveTitle(/TerraEdit/)
    await window.screenshot({ path: 'test-results/screenshots/launch-splash.png' })
  })

  test('start screen loads without errors', async () => {
    const errors = captureConsoleErrors(window)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const errorBanner = window.getByTestId('error-banner')
    const count = await errorBanner.count()
    expect(count).toBe(0)

    expect(errors.length).toBe(0)
  })

  test('start screen shows TerraEdit heading and UI elements', async () => {
    const errors = captureConsoleErrors(window)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/start-screen.png' })

    const heading = window.locator('h1')
    await expect(heading).toBeVisible()
    await expect(heading).toHaveText('TerraEdit')

    const newProjectButton = window.getByTestId('new-project-button')
    await expect(newProjectButton).toBeVisible()

    // Check for Recent Projects section (part of project-list area)
    const projectList = window.getByTestId('project-list')
    await expect(projectList).toBeVisible()

    // With fixture, we should see the sample project in the list
    const projectItem = window.getByTestId('project-item')
    await expect(projectItem.first()).toBeVisible()

    expect(errors.length).toBe(0)
  })

  test('open existing project from fixture', async () => {
    const errors = captureConsoleErrors(window)

    // Open the fixture project by ID
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/fixture-project-opened.png' })

    expect(errors.length).toBe(0)
  })

  test('toggle hillshade via toolbar button', async () => {
    const errors = captureConsoleErrors(window)

    // Open project first
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Find and click the hillshade toggle
    const hillshadeToggle = window.getByTestId('hillshade-toggle')
    await expect(hillshadeToggle).toBeVisible()
    await hillshadeToggle.click()
    await window.waitForTimeout(500)

    await window.screenshot({ path: 'test-results/screenshots/hillshade-toggled.png' })

    expect(errors.length).toBe(0)
  })

  test('back button returns to start screen', async () => {
    // Open project first
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Click back to projects button
    const backButton = window.getByTestId('back-to-projects-button')
    await expect(backButton).toBeVisible()
    await backButton.click()

    // Should return to start screen
    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible({ timeout: 10_000 })

    await window.screenshot({ path: 'test-results/screenshots/back-to-start.png' })
  })
})
