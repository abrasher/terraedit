/**
 * E2E Test Configuration Helper
 *
 * Provides centralized configuration for Electron E2E tests including:
 * - Headless mode support (via CI env var or HEADLESS=true)
 * - Consistent launch options
 * - Test fixture setup and teardown
 * - Common test utilities
 */

import { test as base, _electron as electron, ElectronApplication, Page } from '@playwright/test'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'

/**
 * Configuration options for E2E tests
 */
export interface E2ETestConfig {
  /** Run tests in headless mode (no visible window). Default: true (use HEADLESS=false to show window) */
  headless?: boolean
  /** Test mode flag passed to Electron. Default: true */
  testMode?: boolean
  /** Default timeout for operations in ms. Default: 120000 */
  timeout?: number
  /** Additional args to pass to Electron */
  extraArgs?: string[]
}

/**
 * Result of setting up a test fixture
 */
export interface TestFixture {
  /** Path to the temp directory containing the fixture (use as TERRAEDIT_PROJECTS_ROOT) */
  projectsDir: string
  /** Absolute path to the copied project directory */
  projectDir: string
  /** Project id (project_id) from project.json */
  projectId: string
  /** Project name from project.json (also used as directory name) */
  projectName: string
  /** Call this to clean up the temp directory after tests */
  cleanup: () => Promise<void>
}

/**
 * Default configuration - headless by default (use HEADLESS=false to show window)
 */
export const defaultConfig: Required<E2ETestConfig> = {
  headless: process.env.HEADLESS !== 'false',
  testMode: true,
  timeout: 120_000,
  extraArgs: [],
}

/**
 * Get merged configuration with defaults
 */
export function getConfig(overrides?: E2ETestConfig): Required<E2ETestConfig> {
  return {
    ...defaultConfig,
    ...overrides,
  }
}

/**
 * Build Electron launch options from config
 */
export function buildLaunchOptions(config: Required<E2ETestConfig>, projectsDir?: string) {
  const args = ['out/main/index.js']

  if (config.testMode) {
    args.push('--test-mode')
  }

  args.push(...config.extraArgs)

  return {
    args,
    env: {
      ...process.env,
      TERRAEDIT_TEST_MODE: config.testMode ? 'true' : 'false',
      // Pass projects root for test fixtures
      ...(projectsDir && { TERRAEDIT_PROJECTS_ROOT: projectsDir }),
      // Electron flags for headless mode
      ...(config.headless
        ? {
            // Enable headless mode for Electron
            ELECTRON_ENABLE_LOGGING: '1',
          }
        : {}),
    },
    // For Electron, we use colorScheme to hint at headless behavior
    // The actual headless mode depends on the environment
    colorScheme: config.headless ? ('dark' as const) : undefined,
  }
}

/**
 * Set up a test fixture by copying it to a temp directory
 *
 * @param fixtureName - Name of fixture in tests/fixtures/projects/ (e.g., 'sample-project')
 * @returns Object with projectsDir path and cleanup function
 *
 * @example
 * ```ts
 * const fixture = await setupTestFixture('sample-project')
 * const app = await launchElectron({}, fixture.projectsDir)
 * // ... run tests ...
 * await fixture.cleanup()
 * ```
 */
export async function setupTestFixture(fixtureName: string): Promise<TestFixture> {
  const tempDir = await fs.mkdtemp(path.join(tmpdir(), 'terraedit-e2e-'))
  const fixtureSource = path.join(__dirname, '../../fixtures/projects', fixtureName)
  const projectJsonPath = path.join(fixtureSource, 'project.json')

  const rawProjectJson = await fs.readFile(projectJsonPath, 'utf8')
  let parsedProject: any
  try {
    parsedProject = JSON.parse(rawProjectJson)
  } catch (error) {
    throw new Error(
      `setupTestFixture: failed to parse ${projectJsonPath}: ${error instanceof Error ? error.message : String(error)}`
    )
  }

  const projectName =
    typeof parsedProject?.name === 'string' ? (parsedProject.name as string).trim() : ''
  const projectId =
    typeof parsedProject?.projectId === 'string'
      ? (parsedProject.projectId as string)
      : typeof parsedProject?.project_id === 'string'
        ? (parsedProject.project_id as string)
        : ''

  if (!projectName) {
    throw new Error(`setupTestFixture: project.json is missing valid 'name' field`)
  }

  if (!projectId) {
    throw new Error(`setupTestFixture: project.json is missing valid 'project_id' field`)
  }

  // Basic safety check to avoid copying outside the temp dir.
  if (projectName.includes('/') || projectName.includes('\\') || projectName.includes('..')) {
    throw new Error(`setupTestFixture: invalid project name for directory: ${projectName}`)
  }

  // Important: the backend resolves project directories via project.name, so the
  // destination directory must match the project name.
  const projectDir = path.join(tempDir, projectName)

  await fs.cp(fixtureSource, projectDir, { recursive: true })

  return {
    projectsDir: tempDir,
    projectDir,
    projectId,
    projectName,
    cleanup: async () => {
      try {
        await fs.rm(tempDir, { recursive: true, force: true })
      } catch {
        // Ignore cleanup errors
      }
    },
  }
}

/**
 * Launch Electron app with the given configuration
 *
 * @param configOverrides - Optional config overrides
 * @param projectsDir - Optional path to projects directory (for test fixtures)
 */
export async function launchElectron(
  configOverrides?: E2ETestConfig,
  projectsDir?: string
): Promise<ElectronApplication> {
  const config = getConfig(configOverrides)
  const options = buildLaunchOptions(config, projectsDir)
  return electron.launch(options)
}

/**
 * Test fixtures that provide configured Electron app and window
 */
type ElectronTestFixtures = {
  electronApp: ElectronApplication
  window: Page
  config: Required<E2ETestConfig>
}

/**
 * Extended test with Electron fixtures
 *
 * Usage:
 * ```ts
 * import { electronTest, expect } from '../helpers/electron-test'
 *
 * electronTest.describe('My Tests', () => {
 *   electronTest('does something', async ({ electronApp, window }) => {
 *     await expect(window).toHaveTitle(/TerraEdit/)
 *   })
 * })
 * ```
 */
export const electronTest = base.extend<ElectronTestFixtures>({
  config: [getConfig(), { option: true }],

  electronApp: async ({ config }, use) => {
    const app = await launchElectron(config)
    await use(app)
    await app.close()
  },

  window: async ({ electronApp }, use) => {
    const window = await electronApp.firstWindow()
    // Wait for backend to initialize
    await window.waitForTimeout(5000)
    await use(window)
  },
})

// Re-export expect for convenience
export { expect } from '@playwright/test'

/**
 * Helper: Capture console errors from window
 */
export function captureConsoleErrors(window: Page): string[] {
  const errors: string[] = []
  window.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text())
    }
  })
  return errors
}

/**
 * Helper: Press undo keyboard shortcut (platform-aware)
 */
export async function pressUndo(window: Page): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
  await window.keyboard.press(`${modifier}+z`)
  await window.waitForTimeout(500)
}

/**
 * Helper: Press redo keyboard shortcut (platform-aware)
 */
export async function pressRedo(window: Page): Promise<void> {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
  await window.keyboard.press(`${modifier}+Shift+z`)
  await window.waitForTimeout(500)
}

/**
 * Helper: Get count of edit items in the layer panel
 */
export async function getEditCount(window: Page): Promise<number> {
  const editItems = window.locator('[data-testid^="edit-item-"]')
  return await editItems.count()
}

/**
 * Helper: Open a project by its project_id via the UI
 *
 * Waits for the start screen to load, finds the project in the list,
 * clicks it, and waits for the map view to appear.
 *
 * @param window - Playwright Page object
 * @param projectId - The project_id to open (from project.json)
 * @param options - Optional settings
 */
export async function openProjectById(
  window: Page,
  projectId: string,
  options?: { timeout?: number }
): Promise<void> {
  const timeout = options?.timeout ?? 30_000

  // Wait for start screen to be visible
  const startScreen = window.getByTestId('start-screen')
  await startScreen.waitFor({ state: 'visible', timeout })

  const projectItem = window.locator(`[data-project-id="${projectId}"]`).first()
  await projectItem.waitFor({ state: 'visible', timeout })
  await projectItem.click()

  // Wait for map view to appear
  const mapView = window.getByTestId('map-view')
  await mapView.waitFor({ state: 'visible', timeout })

  // Wait for map initialization to complete (UndoManager registered, edits loaded)
  await window
    .locator('[data-testid="map-view"][data-map-initialized="true"]')
    .waitFor({ state: 'visible', timeout })

  // Wait a bit more for tiles to start loading
  await window.waitForTimeout(500)
}
