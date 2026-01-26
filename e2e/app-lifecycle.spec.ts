import { expect } from '@playwright/test'
import { test } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  captureConsoleErrors,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('App Lifecycle E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.beforeAll(async () => {
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
  })

  test.afterAll(async () => {
    await app.close()
    await fixture.cleanup()
  })

  test('app launches and shows splash screen', async () => {
    await expect(window).toHaveTitle(/TerraEdit/)

    const splashScreen = window.getByTestId('splash-screen')
    await expect(splashScreen).toBeVisible()

    const loadingSpinner = window.getByTestId('loading-spinner')
    await expect(loadingSpinner).toBeVisible()

    const errors = captureConsoleErrors(window)

    await window.screenshot({ path: 'test-results/screenshots/lifecycle-app-launch.png' })

    expect(errors.length).toBe(0)
  })

  test('backend starts successfully', async () => {
    await window.waitForTimeout(5000)

    const splashScreen = window.getByTestId('splash-screen')
    await expect(splashScreen).toBeHidden()

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/lifecycle-backend-started.png' })
  })

  test('start screen renders with fixture project', async () => {
    await window.waitForTimeout(5000)

    const heading = window.locator('h1')
    await expect(heading).toBeVisible()
    await expect(heading).toHaveText('TerraEdit')

    const createProjectButton = window.getByText('New Project')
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

  test('app closes cleanly', async () => {
    await window.waitForTimeout(5000)

    const errors = captureConsoleErrors(window)

    await app.close()

    expect(errors.length).toBe(0)
  })
})
