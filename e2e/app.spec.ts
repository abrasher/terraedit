import { test, expect, _electron as electron } from '@playwright/test'

interface ConsoleLog {
  type: string
  text: string
}

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('TerraEdit E2E Tests', () => {
  let app

  test.beforeAll(() => {
    process.env.TERRAEDIT_TEST_MODE = 'true'
  })

  test.beforeAll(async () => {
    app = await electron.launch({
      args: ['out/main/index.js', '--test-mode'],
    })
  })

  test.afterAll(async () => {
    await app.close()
  })

  test('app launches and shows splash screen', async () => {
    const window = await app.firstWindow()
    await expect(window).toHaveTitle(/TerraEdit/)
    await window.screenshot({ path: 'launch-splash.png' })
  })

  test('start screen loads without errors', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const errorBanner = window.getByTestId('error-banner')
    const count = await errorBanner.count()
    expect(count).toBe(0)
  })

  test('backend starts and transitions to start screen', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)
    await window.screenshot({ path: 'start-screen.png' })

    const heading = window.locator('h1')
    await expect(heading).toBeVisible()
    await expect(heading).toHaveText('TerraEdit')

    const newProjectButton = window.getByText('New Project')
    await expect(newProjectButton).toBeVisible()

    const recentProjectsHeading = window.getByText('Recent Projects')
    await expect(recentProjectsHeading).toBeVisible()

    const emptyState = window.getByText(/No projects found/)
    await expect(emptyState).toBeVisible()

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    expect(errors.length).toBe(0)
  })

  test('keyboard shortcuts work (Cmd+Z)', async () => {
    const window = await app.firstWindow()
    await window.waitForTimeout(5000)

    await window.keyboard.press('Meta+z')
    await window.screenshot({ path: 'keyboard-shortcut.png' })
  })

  test('create new project workflow', async () => {
    const window = await app.firstWindow()

    const errors: string[] = []
    const warnings: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
      if (msg.type() === 'warning') {
        warnings.push(msg.text())
      }
      const text = msg.text()
      if (
        text.includes('handleCreateProject') ||
        text.includes('dtmPath') ||
        text.includes('Setting pending')
      ) {
        console.log('[RENDERER]', msg.type(), ':', text)
      }
    })

    await window.waitForTimeout(5000)

    const newProjectButton = window.getByTestId('new-project-button')
    await newProjectButton.click()

    console.log('[TEST] Clicked New Project button')

    await window.screenshot({ path: 'after-click-new-project.png' })

    await window.waitForTimeout(3000)

    console.log('[TEST] After waiting for dialog, checking for error/warning:', errors, warnings)

    const dialogInput = window.getByTestId('dialog-input')
    await expect(dialogInput).toBeVisible()
    await dialogInput.fill('Test Project')

    const confirmButton = window.getByTestId('dialog-confirm')
    await confirmButton.click()

    await window.waitForTimeout(3000)

    expect(errors.length).toBe(0)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'new-project-map.png' })
  })

  test('toggle hillshade via keyboard shortcut', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const newProjectButton = window.getByText('New Project')
    await newProjectButton.click()

    await window.waitForTimeout(1000)

    const dialogInput = window.getByTestId('dialog-input')
    await expect(dialogInput).toBeVisible()
    await dialogInput.fill('Hillshade Test')

    const confirmButton = window.getByTestId('dialog-confirm')
    await confirmButton.click()

    await window.waitForTimeout(2000)

    await window.keyboard.press('Meta+h')
    await window.waitForTimeout(1000)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'hillshade-toggled.png' })
  })

  test('undo and redo operations work', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    const newProjectButton = window.getByText('New Project')
    await newProjectButton.click()

    await window.waitForTimeout(1000)

    const dialogInput = window.getByTestId('dialog-input')
    await expect(dialogInput).toBeVisible()
    await dialogInput.fill('Undo Redo Test')

    const confirmButton = window.getByTestId('dialog-confirm')
    await confirmButton.click()

    await window.waitForTimeout(2000)

    const errors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    await window.keyboard.press('Meta+z')
    await window.waitForTimeout(500)

    await window.keyboard.press('Meta+Shift+z')
    await window.waitForTimeout(500)

    expect(errors.length).toBe(0)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'undo-redo.png' })
  })

  test('menu actions - new project', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    await window.keyboard.press('Meta+n')
    await window.waitForTimeout(1000)

    const dialogInput = window.getByTestId('dialog-input')
    await expect(dialogInput).toBeVisible()
    await dialogInput.fill('Menu New Project Test')

    const confirmButton = window.getByTestId('dialog-confirm')
    await confirmButton.click()

    await window.waitForTimeout(3000)

    const mapView = window.getByTestId('map-view')
    await expect(mapView).toBeVisible()

    await window.screenshot({ path: 'menu-new-project.png' })
  })

  test('menu actions - open project', async () => {
    const window = await app.firstWindow()

    await window.waitForTimeout(5000)

    await window.keyboard.press('Meta+o')
    await window.waitForTimeout(1000)

    await window.screenshot({ path: 'menu-open-project.png' })
  })
})
