import { expect } from '@playwright/test'
import { test } from '@playwright/test'
import {
  launchElectron,
  setupTestFixture,
  captureConsoleErrors,
  type TestFixture,
} from './helpers/electron-test'
import type { ElectronApplication, Page } from '@playwright/test'
import { promises as fs } from 'node:fs'
import path from 'node:path'

/*

TODO: Error handling tests are currently skipped because they require:

1. Proper access to window.electronAPI in the test environment
   - The preload script must expose testable API methods (showOpenDialog, killBackend, etc.)
   - Mocking these methods via window.evaluate() fails when the API is not defined

2. More complex test infrastructure than currently implemented
   - Ability to simulate backend crashes (killBackend)
   - Ability to mock file dialog responses (showOpenDialog)
   - Ability to simulate network timeouts (mockSlowResponse)

3. Either:
   a) Expose testable Electron API methods in preload script, OR
   b) Restructure tests to use actual Electron functionality instead of mocking, OR
   c) Add test-specific preload script that allows mocking

Once these prerequisites are met, remove test.skip() calls to enable these tests.

*/

// TODO: Re-enable after edit-persistence spec implementation
test.describe.skip('Error Handling E2E Tests', () => {
  let app: ElectronApplication
  let window: Page
  let fixture: TestFixture
  const testTempDir = path.join(__dirname, '../test-temp')

  test.beforeAll(async () => {
    await fs.mkdir(testTempDir, { recursive: true })
    fixture = await setupTestFixture('sample-project')
    app = await launchElectron({}, fixture.projectsDir)
    window = await app.firstWindow()
    await window.waitForTimeout(5000)
  })

  test.afterAll(async () => {
    try {
      await app.close()
    } catch {
      // Ignore
    }
    await fixture.cleanup()
    try {
      await fs.rm(testTempDir, { recursive: true, force: true })
    } catch {
      // Ignore
    }
  })

  test.skip('file dialog cancel', async () => {
    test.skip(
      true,
      'Requires window.electronAPI.showOpenDialog to be properly exposed in preload script for mocking'
    )
    const newProjectButton = window.getByText('New Project')
    await newProjectButton.click()

    const errors = captureConsoleErrors(window)

    window.evaluate(() => {
      ;(
        window as unknown as {
          electronAPI: { showOpenDialog: () => Promise<{ canceled: boolean }> }
        }
      ).electronAPI.showOpenDialog = () => Promise.resolve({ canceled: true })
    })

    await window.waitForTimeout(1000)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/error-handling-dialog-cancel.png' })

    expect(errors.length).toBe(0)
  })

  test.skip('invalid DTM file', async () => {
    test.skip(
      true,
      'Requires window.electronAPI.showOpenDialog to be properly exposed in preload script for mocking'
    )
    const invalidFile = path.join(testTempDir, 'invalid.txt')
    await fs.writeFile(invalidFile, 'Not a valid GeoTIFF file')

    const newProjectButton = window.getByText('New Project')
    await newProjectButton.click()

    window.evaluate((filePath) => {
      ;(
        window as unknown as {
          electronAPI: { showOpenDialog: () => Promise<{ canceled: boolean; filePaths: string[] }> }
        }
      ).electronAPI.showOpenDialog = () =>
        Promise.resolve({ canceled: false, filePaths: [filePath] })
    }, invalidFile)

    await window.waitForTimeout(2000)

    const errorMessage = window.getByTestId('error-message')
    await expect(errorMessage).toBeVisible()

    const errorText = await errorMessage.textContent()
    expect(errorText).toMatch(/invalid|unsupported/i)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/error-handling-invalid-dtm.png' })
  })

  test.skip('corrupt project', async () => {
    test.skip(
      true,
      'Requires window.electronAPI.showOpenDialog to be properly exposed in preload script for mocking'
    )
    const projectDir = path.join(testTempDir, 'corrupt-project')
    await fs.mkdir(projectDir, { recursive: true })
    const projectFile = path.join(projectDir, 'project.json')
    await fs.writeFile(projectFile, '{ invalid json }', 'utf8')

    const openProjectButton = window.getByText('Open Project')
    await openProjectButton.click()

    window.evaluate((projectPath) => {
      ;(
        window as unknown as {
          electronAPI: { showOpenDialog: () => Promise<{ canceled: boolean; filePaths: string[] }> }
        }
      ).electronAPI.showOpenDialog = () =>
        Promise.resolve({ canceled: false, filePaths: [projectPath] })
    }, projectDir)

    await window.waitForTimeout(2000)

    const errorMessage = window.getByTestId('error-message')
    await expect(errorMessage).toBeVisible()

    const errorText = await errorMessage.textContent()
    expect(errorText).toMatch(/corrupt|parse error/i)

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/error-handling-corrupt-project.png' })
  })

  test.skip('backend crash recovery', async () => {
    test.skip(
      true,
      'Requires window.electronAPI.killBackend to be exposed in preload script; complex infrastructure for backend crash simulation'
    )
    const errors = captureConsoleErrors(window)

    window.evaluate(() => {
      ;(
        window as unknown as { electronAPI: { killBackend: () => boolean } }
      ).electronAPI.killBackend = () => true
    })

    await window.evaluate(() => {
      ;(
        window as unknown as { electronAPI: { killBackend?: () => void } }
      ).electronAPI.killBackend?.()
    })

    await window.waitForTimeout(3000)

    const crashDialog = window.getByTestId('error-dialog')
    await expect(crashDialog).toBeVisible()

    const crashMessage = crashDialog.getByText(/backend.*crash|unexpected error/i)
    await expect(crashMessage).toBeVisible()

    const quitButton = window.getByText('Quit')
    await expect(quitButton).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/error-handling-backend-crash.png' })

    expect(errors.length).toBeGreaterThan(0)
  })

  test.skip('network timeout', async () => {
    test.skip(
      true,
      'Requires window.electronAPI.showOpenDialog and window.electronAPI.mockSlowResponse to be properly exposed in preload script'
    )
    window.evaluate(() => {
      ;(
        window as unknown as { electronAPI: { mockSlowResponse: () => Promise<void> } }
      ).electronAPI.mockSlowResponse = () => new Promise((resolve) => setTimeout(resolve, 10_000))
    })

    const newProjectButton = window.getByText('New Project')
    await newProjectButton.click()

    const validFile = path.join(testTempDir, 'test.tif')
    await fs.writeFile(validFile, Buffer.from([0, 0, 0, 0]))

    window.evaluate((filePath) => {
      ;(
        window as unknown as {
          electronAPI: { showOpenDialog: () => Promise<{ canceled: boolean; filePaths: string[] }> }
        }
      ).electronAPI.showOpenDialog = () =>
        Promise.resolve({ canceled: false, filePaths: [filePath] })
    }, validFile)

    const loadingIndicator = window.getByTestId('loading-indicator')
    await expect(loadingIndicator).toBeVisible()

    await window.screenshot({ path: 'test-results/screenshots/error-handling-network-loading.png' })

    const startScreen = window.getByTestId('start-screen')
    await expect(startScreen).toBeVisible()

    const cancelButton = window.getByText('Cancel')
    await expect(cancelButton).toBeEnabled()

    await cancelButton.click()

    const errors = captureConsoleErrors(window)

    expect(errors.length).toBe(0)
  })
})
