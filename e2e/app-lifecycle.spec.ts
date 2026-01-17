import { test, expect, _electron as electron } from '@playwright/test'

interface ConsoleLog {
  type: string
  text: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('App Lifecycle E2E Tests', () => {
  let app

  test.beforeAll(async () => {
    app = await electron.launch({
      args: ['out/main/index.js'],
    })
  })

  test.afterAll(async () => {
    await app.close()
  })

  test('app launches and shows splash screen', async () => {
    const window = await app.firstWindow()

    await expect(window).toHaveTitle(/TerraEdit/)

    const splashScreen = window.getByTestId('splash-screen')
    await expect(splashScreen).toBeVisible()

    const loadingSpinner = window.getByTestId('loading-spinner')
    await expect(loadingSpinner).toBeVisible()

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    await window.screenshot({ path: 'lifecycle-app-launch.png' })

    expect(errors.length).toBe(0)
  })

  test('backend starts successfully', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const splashScreen = window.getByTestId('splash-screen')
    await expect(splashScreen).toBeHidden()

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    await window.screenshot({ path: 'lifecycle-backend-started.png' })
  })

  test('start screen renders', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const heading = window.locator('h1')
    await expect(heading).toBeVisible()
    await expect(heading).toHaveText('TerraEdit')

    const createProjectButton = window.getByText('New Project')
    await expect(createProjectButton).toBeVisible()

    const projectListArea = window.getByTestId('project-list')
    await expect(projectListArea).toBeVisible()

    await window.screenshot({ path: 'lifecycle-start-screen.png' })
  })

  test('app closes cleanly', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    await app.close()

    expect(errors.length).toBe(0)
  })
})
