import { expect } from '@playwright/test'
import { test } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  openProjectById,
  captureConsoleErrors,
  getEditCount,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'

test.describe('Project Management E2E Tests', () => {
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

  test('list projects shows fixture project name', async () => {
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

  test('open fixture project shows map view', async () => {
    const errors = captureConsoleErrors(window)

    // Open the fixture project by ID
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    const projectNameDisplay = window.getByTestId('project-name-display')
    await expect(projectNameDisplay).toBeVisible()
    await expect(projectNameDisplay).toContainText('Sample Test Project')

    await window.screenshot({ path: 'test-results/screenshots/fixture-project-opened.png' })

    expect(errors.length).toBe(0)
  })

  test('opening project loads edits from fixture', async () => {
    await openProjectById(window, fixture.projectId)

    // Fixture has 3 edits
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(3)
  })

  test('close project returns to start screen', async () => {
    // Open project first
    await openProjectById(window, fixture.projectId)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    // Close project via back button
    const backButton = window.getByTestId('back-to-projects-button')
    await expect(backButton).toBeVisible()
    await backButton.click()

    // Should return to start screen
    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible({ timeout: 10_000 })

    await window.screenshot({ path: 'test-results/screenshots/project-closed.png' })
  })

  test('reopen project preserves edit count', async () => {
    // Open project
    await openProjectById(window, fixture.projectId)
    const initialEditCount = await getEditCount(window)
    expect(initialEditCount).toBe(3)

    // Close project
    const backButton = window.getByTestId('back-to-projects-button')
    await backButton.click()
    await expect(window.getByTestId('start-screen')).toBeVisible({ timeout: 10_000 })

    // Reopen project
    await openProjectById(window, fixture.projectId)

    // Edit count should be preserved
    await expect.poll(() => getEditCount(window), { timeout: 15_000 }).toBe(initialEditCount)
  })
})
