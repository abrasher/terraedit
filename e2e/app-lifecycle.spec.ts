import { expect } from '@playwright/test'
import { test } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  captureConsoleErrors,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'

test.describe('App Lifecycle E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.setTimeout(120_000)

  test.beforeEach(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
  })

  test.afterEach(async () => {
    if (app) {
      await app.close()
    }
    if (fixture) {
      await fixture.cleanup()
    }
  })

  test('app launches and shows splash screen initially', async () => {
    // This test runs immediately after launch to catch splash screen
    await expect(window).toHaveTitle(/TerraEdit/)

    // The splash screen should be visible immediately after launch while backend starts
    // It shows "Waiting on tile server..." until backend is ready
    const splashScreen = window.getByTestId('splash-screen')
    const loadingSpinner = window.getByTestId('loading-spinner')

    // Wait for splash screen to become visible (it should appear quickly)
    await expect(splashScreen).toBeVisible({ timeout: 5000 })
    await expect(loadingSpinner).toBeVisible()

    const errors = captureConsoleErrors(window)
    await window.screenshot({ path: 'test-results/screenshots/lifecycle-app-launch.png' })
    expect(errors.length).toBe(0)
  })

  test('backend starts and transitions to start screen', async () => {
    // Wait for backend to initialize and start screen to appear
    await window.waitForTimeout(5000)

    const splashScreen = window.getByTestId('splash-screen')
    await expect(splashScreen).toBeHidden({ timeout: 15_000 })

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/lifecycle-backend-started.png' })
  })

  test('start screen renders with fixture project', async () => {
    await window.waitForTimeout(5000)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const heading = window.locator('h1')
    await expect(heading).toBeVisible()
    await expect(heading).toHaveText('TerraEdit')

    const createProjectButton = window.getByTestId('new-project-button')
    await expect(createProjectButton).toBeVisible()

    const projectListArea = window.getByTestId('project-list')
    await expect(projectListArea).toBeVisible()

    // With fixture, we should see the sample project
    const projectItem = window.getByTestId('project-item')
    await expect(projectItem.first()).toBeVisible()

    await window.screenshot({
      path: 'test-results/screenshots/lifecycle-start-screen-with-fixture.png',
    })
  })

  test('app closes cleanly without errors', async () => {
    await window.waitForTimeout(5000)

    const errors = captureConsoleErrors(window)

    // Start screen should be visible before closing
    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    // App will close in afterEach, just verify no errors so far
    expect(errors.length).toBe(0)
  })
})
