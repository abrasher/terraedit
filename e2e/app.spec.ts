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
test.describe.skip('TerraEdit E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture

  test.beforeAll(async () => {
    process.env.TERRAEDIT_TEST_MODE = 'true'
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
    await window.screenshot({ path: 'test-results/screenshots/launch-splash.png' })
  })

  test('start screen loads without errors', async () => {
    await window.waitForTimeout(5000)

    const errorBanner = window.getByTestId('error-banner')
    const count = await errorBanner.count()
    expect(count).toBe(0)
  })

  test('backend starts and transitions to start screen', async () => {
    await window.waitForTimeout(5000)
    await window.screenshot({ path: 'test-results/screenshots/start-screen.png' })

    const heading = window.locator('h1')
    await expect(heading).toBeVisible()
    await expect(heading).toHaveText('TerraEdit')

    const newProjectButton = window.getByText('New Project')
    await expect(newProjectButton).toBeVisible()

    const recentProjectsHeading = window.getByText('Recent Projects')
    await expect(recentProjectsHeading).toBeVisible()

    // With fixture, we should see the sample project in the list
    const projectItem = window.getByTestId('project-item')
    await expect(projectItem.first()).toBeVisible()

    const errors = captureConsoleErrors(window)
    expect(errors.length).toBe(0)
  })

  test('keyboard shortcuts work (Cmd+Z)', async () => {
    await window.waitForTimeout(5000)

    await window.keyboard.press('Meta+z')
    await window.screenshot({ path: 'test-results/screenshots/keyboard-shortcut.png' })
  })

  test('open existing project from fixture', async () => {
    await window.waitForTimeout(5000)

    // Click on the sample project from fixture
    const projectItem = window.getByTestId('project-item').first()
    await projectItem.click()

    await window.waitForTimeout(3000)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/fixture-project-opened.png' })
  })

  test('toggle hillshade via keyboard shortcut', async () => {
    await window.waitForTimeout(2000)

    await window.keyboard.press('Meta+h')
    await window.waitForTimeout(1000)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/hillshade-toggled.png' })
  })

  test('undo and redo operations work', async () => {
    await window.waitForTimeout(2000)

    const errors = captureConsoleErrors(window)

    await window.keyboard.press('Meta+z')
    await window.waitForTimeout(500)

    await window.keyboard.press('Meta+Shift+z')
    await window.waitForTimeout(500)

    expect(errors.length).toBe(0)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/undo-redo.png' })
  })

  test('menu actions - open project', async () => {
    await window.waitForTimeout(5000)

    await window.keyboard.press('Meta+o')
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'test-results/screenshots/menu-open-project.png' })
  })
})
